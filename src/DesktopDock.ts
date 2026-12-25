import type { PointerEvent as ReactPointerEvent } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { availableMonitors, currentMonitor, cursorPosition, getCurrentWindow, type Monitor } from "@tauri-apps/api/window";

type Point = [number, number];
type Side = "left" | "right" | "top";
type Dock = { side: Side; home: Point; hidden: Point };
export const isUnifiedWorkspace = () => isTauri() && /Windows/.test(navigator.userAgent);
const widthOfStrip = 248;
let attach: { label: string; left: boolean } | undefined;
let dock: Dock | undefined;
let moving = false;
let collapsed = false;
let holdDockOpen = false;
let generation = 0;
let stripHovered = false;
let hiding = false;
let timeout = 0;
let transition: Promise<void> = Promise.resolve();
let dragToken = 0;
let activeDragEnd: (() => void) | undefined;

// Sleep/wake can swallow pointerup and leave a native positioning call
// pending for a long time. Any sign the window regained attention ends the
// stale drag immediately instead of waiting for that call to return.
function resetStaleDrag() {
  dragToken += 1;
  activeDragEnd?.();
  activeDragEnd = undefined;
  moving = false;
  hiding = false;
  transition = Promise.resolve();
}
if (typeof window !== "undefined") {
  window.addEventListener("blur", resetStaleDrag);
  window.addEventListener("focus", resetStaleDrag);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resetStaleDrag();
  });
}

export function setAttachedStrip(label: string, left: boolean) {
  if (attach?.label !== label) stripHovered = false;
  attach = { label, left };
}

export function clearAttachedStrip(label: string) {
  if (attach?.label === label) {
    attach = undefined;
    stripHovered = false;
  }
}

export function setStripHover(label: string, inside: boolean) {
  if (attach?.label === label) stripHovered = inside;
}

export function isMovingWindow() {
  return moving || hiding;
}

export function positionAttachedWindows(position?: Point, dragOffset?: Point, showEdge = false) {
  return invoke<void>("position_with_edge", {
    position,
    dragOffset,
    edge: attach?.label,
    left: attach?.left ?? false,
    hideEdge: !showEdge && !!document.documentElement.dataset.dockedEdge,
    showEdge,
  });
}

export function setWorkspaceVisible(visible: boolean) {
  const win = getCurrentWindow();
  return invoke<void>("set_workspace_visibility", {
    visible,
    edge: attach?.label,
    edgeVisible: visible && !document.documentElement.dataset.dockedEdge,
  }).catch(() => visible ? win.show() : win.hide());
}

function adjacentMonitor(side: Side, monitor: Monitor, monitors: Monitor[], spanStart: number, spanEnd: number) {
  const { position, size } = monitor;
  return monitors.some((other) => {
    const { x, y } = other.position;
    const { width, height } = other.size;
    if (x === position.x && y === position.y) return false;
    const crosses = (start: number, end: number) => start < spanEnd && end > spanStart;
    if (side === "left") return x < position.x && x + width >= position.x && crosses(y, y + height);
    if (side === "right") return x <= position.x + size.width && x + width > position.x + size.width && crosses(y, y + height);
    return y < position.y && y + height >= position.y && crosses(x, x + width);
  });
}

async function dockNearEdge(preferred: Side): Promise<Dock | undefined> {
  const win = getCurrentWindow();
  const [monitor, monitors, outer, client, size, maximized] = await Promise.all([
    currentMonitor(), availableMonitors(), win.outerPosition(), win.innerPosition(), win.innerSize(), win.isMaximized(),
  ]);
  if (!monitor || maximized) return;
  const { position, size: work } = monitor.workArea;
  const scale = monitor.scaleFactor;
  const right = position.x + work.width;
  const tolerance = Math.round(12 * scale);
  const peek = Math.round(10 * scale);
  const gutter = isUnifiedWorkspace() ? Math.round(110 * scale) : 0;
  client.x += gutter;
  size.width -= gutter * 2;
  const dx = client.x - outer.x;
  const dy = client.y - outer.y;
  const homeX = Math.max(position.x, Math.min(client.x, right - size.width)) - dx;
  const bottom = position.y + work.height;
  const homeY = Math.max(position.y, Math.min(client.y, bottom - size.height)) - dy;
  const enoughVisible = client.x + size.width > position.x && client.x < right && client.y + size.height > position.y && client.y < bottom;

  if (!enoughVisible) return;
  const positions: Record<Side, [boolean, Point, Point]> = {
    left: [client.x <= position.x + tolerance, [position.x - dx, homeY], [position.x + peek - size.width - dx, homeY]],
    right: [client.x + size.width >= right - tolerance, [right - size.width - dx, homeY], [right - peek - dx, homeY]],
    top: [client.y <= position.y + tolerance, [homeX, position.y - dy], [homeX, position.y + peek - size.height - dy]],
  };
  const sides: Side[] = ["left", "right", "top"];
  for (const side of [preferred, ...sides.filter((entry) => entry !== preferred)]) {
    const [touches, home, hidden] = positions[side];
    const along = side === "top" ? client.x : client.y;
    const span = side === "top" ? size.width : size.height;
    if (touches && !adjacentMonitor(side, monitor, monitors, along, along + span)) return { side, home, hidden };
  }
}

function animate(start: Point, end: Point, reveal = false, token = dragToken) {
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
  const then = performance.now();
  return new Promise<void>((resolve, reject) => {
    const frame = async () => {
      const elapsed = performance.now() - then;
      const amount = duration ? Math.min(1, elapsed / duration) : 1;
      const eased = 1 - (1 - amount) ** 3;
      const point: Point = [Math.round(start[0] + (end[0] - start[0]) * eased), Math.round(start[1] + (end[1] - start[1]) * eased)];
      try {
        if (token !== dragToken) { resolve(); return; }
        await positionAttachedWindows(point, undefined, reveal && amount === 1);
        if (token !== dragToken) { resolve(); return; }
        if (amount < 1) requestAnimationFrame(frame);
        else resolve();
      } catch (error) { reject(error); }
    };
    requestAnimationFrame(frame);
  });
}

function setPeek(side?: Side) {
  if (side) document.documentElement.dataset.dockedEdge = side;
  else delete document.documentElement.dataset.dockedEdge;
  window.dispatchEvent(new Event("shimmer-dock-change"));
}

function cancelHide() {
  window.clearTimeout(timeout);
  generation += 1;
}

export async function revealDockedWindow(holdOpen = false) {
  if (holdOpen) holdDockOpen = true;
  cancelHide();
  const anchor = dock;
  if (!anchor || !collapsed) return;
  collapsed = false;
  hiding = true;
  transition = transition.then(async () => {
    const start = await getCurrentWindow().outerPosition();
    await animate([start.x, start.y], anchor.home, true);
  }).catch(async () => {
    await positionAttachedWindows(anchor.home, undefined, true).catch(() => {});
  }).finally(() => {
    hiding = false;
    setPeek();
    scheduleDock(anchor.side, true, 100);
  });
  await transition;
}

export async function retractWorkspace() {
  const anchor = dock;
  if (anchor && !await getCurrentWindow().isMaximized()) {
    holdDockOpen = false;
    scheduleDock(anchor.side, false, 0);
  } else await setWorkspaceVisible(false);
}

async function pointerInside() {
  const win = getCurrentWindow();
  const [cursor, origin, size] = await Promise.all([cursorPosition(), win.innerPosition(), win.innerSize()]);
  const inRect = (x: number, y: number, width: number, height: number) =>
    cursor.x >= x && cursor.x < x + width && cursor.y >= y && cursor.y < y + height;
  if (isUnifiedWorkspace()) {
    const scale = window.devicePixelRatio;
    return Array.from(document.querySelectorAll(".workspace-frame .app-shell, .workspace-rail .edge-tab")).some((element) => {
      const rect = element.getBoundingClientRect();
      return inRect(origin.x + rect.left * scale, origin.y + rect.top * scale, rect.width * scale, rect.height * scale);
    });
  }
  if (inRect(origin.x, origin.y, size.width, size.height)) return true;
  const strip = attach && stripHovered && await WebviewWindow.getByLabel(attach.label);
  if (!strip || !await strip.isVisible()) return false;
  const [edge, edgeSize] = await Promise.all([strip.innerPosition(), strip.innerSize()]);
  return inRect(edge.x, edge.y, edgeSize.width, edgeSize.height);
}

function scheduleDock(preferred: Side, returning = false, delay = 500, outsideSince?: number) {
  cancelHide();
  if (holdDockOpen) return;
  const request = generation;
  timeout = window.setTimeout(async () => {
    try {
      const win = getCurrentWindow();
      const candidate = dock ?? await dockNearEdge(preferred);
      if (!candidate || !await win.isVisible() || await win.isMinimized() || await win.isMaximized()) return;
      const inside = returning && await pointerInside();
      if (request !== generation || moving || hiding || collapsed) return;
      if (returning) {
        const now = performance.now();
        if (inside || outsideSince === undefined || now - outsideSince < 500) {
          scheduleDock(preferred, true, 100, inside ? undefined : outsideSince ?? now);
          return;
        }
      }
      dock = candidate;
      collapsed = true;
      hiding = true;
      setPeek(candidate.side);
      transition = win.outerPosition()
        .then((start) => animate([start.x, start.y], candidate.hidden))
        .catch(async () => {
          dock = undefined;
          collapsed = false;
          await positionAttachedWindows(candidate.home).catch(() => {});
          setPeek();
        })
        .finally(() => { hiding = false; });
    } catch { /* A closed window can no longer dock. */ }
  }, delay);
}

export function beginWindowDrag(event: ReactPointerEvent<HTMLElement>) {
  if (!isTauri() || event.button !== 0 || collapsed ||
      (event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
  // A fresh pointerdown supersedes any stale drag left by sleep/wake.
  if (moving || hiding) resetStaleDrag();
  const win = getCurrentWindow();
  const target = event.currentTarget;
  const { pointerId, screenX, screenY } = event;
  const initial = Promise.all([win.outerPosition(), cursorPosition(), win.scaleFactor(), win.isMaximized()]);
  const token = ++dragToken;
  let screen = { x: screenX, y: screenY };
  let frame = 0;
  let sent = false;
  let ended = false;
  let inFlight: Promise<void> = Promise.resolve();
  target.setPointerCapture(pointerId);
  cancelHide();
  moving = true;

  const moveNative = async (final = false) => {
    const [origin, cursor, scale, maximized] = await initial;
    if (maximized || token !== dragToken || (ended && !final)) return;
    if (isUnifiedWorkspace()) {
      return positionAttachedWindows(undefined, [Math.round(cursor.x - origin.x), Math.round(cursor.y - origin.y)]);
    }
    return positionAttachedWindows([Math.round(origin.x + (screen.x - screenX) * scale), Math.round(origin.y + (screen.y - screenY) * scale)]);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId || ended) return;
    screen = { x: ev.screenX, y: ev.screenY };
    if (!sent && Math.hypot(screen.x - screenX, screen.y - screenY) < 3) return;
    if (!sent) dock = undefined;
    sent = true;
    if (!frame) frame = requestAnimationFrame(() => {
      inFlight = moveNative().catch(() => {}).finally(() => { frame = 0; });
    });
  };
  const finish = (ev?: PointerEvent) => {
    if (ended) return;
    ended = true;
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", stop);
    target.removeEventListener("pointercancel", stop);
    target.removeEventListener("lostpointercapture", stop);
    cancelAnimationFrame(frame);
    if (activeDragEnd === finish) activeDragEnd = undefined;
    // Clear moving now; never wait for a native positioning call that
    // sleep may have left pending. Late results check the token and are
    // dropped instead of pulling the window back.
    if (token === dragToken) moving = false;
    if (sent && ev?.type === "pointerup" && token === dragToken) {
      holdDockOpen = false;
      void inFlight.then(() => moveNative(true)).catch(() => {});
      if (isUnifiedWorkspace()) {
        const dx = ev.screenX - screenX;
        const dy = ev.screenY - screenY;
        scheduleDock(-dy > Math.abs(dx) ? "top" : dx < 0 ? "left" : "right");
      }
    }
    if (dock && !collapsed) scheduleDock(dock.side, true, 100);
    window.dispatchEvent(new Event("shimmer-drag-end"));
  };
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    finish(ev);
  };
  activeDragEnd = finish;
  void initial.catch(() => {});
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", stop);
  target.addEventListener("pointercancel", stop);
  target.addEventListener("lostpointercapture", stop);
}

export { widthOfStrip };
