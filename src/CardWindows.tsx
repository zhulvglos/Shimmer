import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo, listen, TauriEvent } from "@tauri-apps/api/event";
import { WebviewWindow, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { currentMonitor, getCurrentWindow, LogicalPosition, PhysicalPosition } from "@tauri-apps/api/window";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { cardTitle, useLocalCards, type LocalCard } from "./cardStore";

const edgeWidth = 154;
const edgeHeight = 296;
type OverlayAction = { key: string; id: string };
const overlayUrl = (kind: "edge" | "float", key: string, id = "") =>
  `index.html?${new URLSearchParams({ cardWindow: kind, key, id })}`;

async function windowOrigin() {
  const win = getCurrentWindow();
  const [position, size, scale, monitor] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor(), currentMonitor()]);
  const area = monitor?.workArea;
  const leftSpace = area ? position.x - area.position.x : edgeWidth * scale;
  const rightSpace = area ? area.position.x + area.size.width - position.x - size.width : edgeWidth * scale;
  const left = leftSpace > rightSpace;
  return { position, size, scale, area, left, visible: await win.isVisible() && !await win.isMinimized() };
}

export function useCardWindows(key: string, cards: LocalCard[], enabled: boolean, jump: (id: string) => void, showError: (message: string) => void) {
  const [floats, setFloats] = useState<string[]>([]);
  const windows = useRef(new Map<string, WebviewWindow>());
  const request = useRef({ key, enabled });
  request.current = { key, enabled };
  const held = useRef<string[]>([]);
  const update = (ids: string[]) => { held.current = ids; setFloats(ids); };
  const closeFloat = (id: string) => {
    update(held.current.filter((item) => item !== id));
    const win = windows.current.get(id);
    windows.current.delete(id);
    void win?.close().catch(() => {});
  };
  useEffect(() => {
    update([]);
    for (const win of windows.current.values()) void win.close().catch(() => {});
    windows.current.clear();
  }, [key, enabled]);
  useEffect(() => {
    for (const id of held.current) if (!cards.some((card) => card.id === id && !card.deletedAt)) closeFloat(id);
  }, [cards]);

  const onJump = useRef(jump);
  onJump.current = jump;
  useEffect(() => {
    if (!isTauri()) return;
    const handlers: Promise<UnlistenFn>[] = [
      listen<OverlayAction>("shimmer-card-jump", ({ payload }) => {
        if (payload.key !== key || !enabled) return;
        onJump.current(payload.id);
        const main = getCurrentWindow();
        void main.unminimize().then(() => main.show()).then(() => main.setFocus()).catch(() => {});
      }),
      listen<OverlayAction>("shimmer-card-close", ({ payload }) => {
        if (payload.key === key) closeFloat(payload.id);
      }),
    ];
    return () => { for (const pending of handlers) void pending.then((unlisten) => unlisten()).catch(() => {}); };
  }, [key, enabled]);

  const hasPins = cards.some((card) => card.pinned && !card.deletedAt);
  useEffect(() => {
    if (!enabled || !hasPins || !isTauri()) return;
    let live = true;
    let busy = false;
    let edge: WebviewWindow | undefined;
    let timer: number | undefined;
    const follow = async () => {
      if (!edge || busy) return;
      busy = true;
      try {
        const { position, size, scale, area, left, visible } = await windowOrigin();
        if (!live || !edge) return;
        if (!visible) { await edge.hide(); return; }
        const idealX = left ? position.x - edgeWidth * scale : position.x + size.width;
        const minX = area?.position.x ?? idealX;
        const maxX = area ? minX + area.size.width - edgeWidth * scale : idealX;
        const x = Math.max(minX, Math.min(idealX, maxX));
        const minY = area?.position.y ?? position.y;
        const maxY = area ? minY + area.size.height - edgeHeight * scale : position.y + 130 * scale;
        const y = Math.max(minY, Math.min(position.y + 112 * scale, maxY));
        await edge.setPosition(new PhysicalPosition(x, y));
        await emitTo(edge.label, "shimmer-edge-side", left);
        await edge.show();
      } catch {
        // The user can still open the saved card from the main list.
      } finally { busy = false; }
    };
    const child = new WebviewWindow(`shimmer-edge-${crypto.randomUUID()}`, {
      url: overlayUrl("edge", key), title: "闪念贴边条", width: edgeWidth, height: edgeHeight,
      decorations: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, visible: false, focus: false, resizable: false,
    });
    void child.once("tauri://created", () => {
      if (!live) { void child.close().catch(() => {}); return; }
      edge = child;
      void follow();
      timer = window.setInterval(follow, 200);
    });
    void child.once("tauri://error", () => { if (live) showError("无法打开贴边条"); });
    return () => {
      live = false;
      window.clearInterval(timer);
      void edge?.close().catch(() => {});
    };
  }, [key, hasPins, enabled, showError]);

  const toggleFloat = async (id: string) => {
    if (held.current.includes(id)) { closeFloat(id); return; }
    if (held.current.length >= 2) { showError("最多同时浮贴 2 张"); return; }
    update([...held.current, id]);
    if (!isTauri()) return;
    try {
      const { position, size, scale, area } = await windowOrigin();
      if (request.current.key !== key || !request.current.enabled || !held.current.includes(id)) return;
      const left = area?.position.x ?? position.x;
      const top = area?.position.y ?? position.y;
      const step = (held.current.indexOf(id) + 1) * 24 * scale;
      const x = Math.max(left, Math.min(position.x + size.width + step, area ? left + area.size.width - 260 * scale : position.x + size.width + step));
      const y = Math.max(top, Math.min(position.y + step + 70 * scale, area ? top + area.size.height - 220 * scale : position.y + step + 70 * scale));
      const child = new WebviewWindow(`shimmer-float-${crypto.randomUUID()}`, {
        url: overlayUrl("float", key, id), title: "闪念浮贴", width: 260, height: 220,
        x: x / scale, y: y / scale, alwaysOnTop: true, skipTaskbar: true, decorations: false, transparent: true, resizable: false,
      });
      void child.once("tauri://created", () => {
        if (request.current.key !== key || !request.current.enabled || !held.current.includes(id)) void child.close().catch(() => {});
        else {
          windows.current.set(id, child);
          void child.once(TauriEvent.WINDOW_DESTROYED, () => {
            if (windows.current.get(id) !== child) return;
            windows.current.delete(id);
            update(held.current.filter((item) => item !== id));
          }).catch(() => {});
        }
      });
      void child.once("tauri://error", () => { closeFloat(id); showError("无法打开浮贴"); });
    } catch {
      closeFloat(id);
      showError("无法打开浮贴");
    }
  };
  return { floats, toggleFloat, closeFloat };
}

function CardFloat({ card, close, jump, index = 0 }: { card: LocalCard; close: () => void; jump: () => void; index?: number }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; baseX: number; baseY: number } | null>(null);
  const text = new DOMParser().parseFromString(card.body, "text/html").body.textContent;
  return <article className="card-floating" style={isTauri() ? undefined : { right: 12 + index * 20 - offset.x, top: 110 + index * 35 + offset.y }}>
    <header onPointerDown={(e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      if (isTauri()) {
        const start = { x: e.screenX, y: e.screenY };
        e.currentTarget.setPointerCapture(e.pointerId);
        const win = getCurrentWebviewWindow();
        const target = e.currentTarget;
        void Promise.all([win.outerPosition(), win.scaleFactor()]).then(([position, scale]) => {
          if (target.hasPointerCapture(e.pointerId)) drag.current = { ...start, baseX: position.x / scale, baseY: position.y / scale };
        }).catch(() => {});
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.screenX, y: e.screenY, baseX: offset.x, baseY: offset.y };
    }} onPointerMove={(e) => {
      if (!drag.current) return;
      const { x, y, baseX, baseY } = drag.current;
      const next = { x: baseX + e.screenX - x, y: baseY + e.screenY - y };
      if (isTauri()) void getCurrentWindow().setPosition(new LogicalPosition(next.x, next.y)).catch(() => {});
      else setOffset(next);
    }} onLostPointerCapture={() => { drag.current = null; }}>
      <button type="button" onClick={jump} title="在闪念中打开">{cardTitle(card)}</button>
      <button type="button" aria-label="收回浮贴" onClick={close}>×</button>
    </header>
    <div className="card-floating-body">
      {card.kind === "memos" ? card.lines.filter((line) => line.text.trim()).map((line, i) =>
        <div key={i} className={line.done ? "done" : ""}>{line.done ? "☑" : "☐"} {line.text}</div>) : text}
    </div>
  </article>;
}

function EdgeCards({ cards, left, jump }: { cards: LocalCard[]; left: boolean; jump: (id: string) => void }) {
  return <div className={`card-edge-list${left ? " left" : ""}`}>
    {cards.filter((card) => card.pinned && !card.deletedAt).map((card) => {
      const title = cardTitle(card);
      const chars = Array.from(title);
      return <button type="button" key={card.id} title={title} aria-label={`打开贴边卡片 ${title}`} onClick={() => jump(card.id)}>
        <span className="edge-short">{chars.length > 3 ? `${chars.slice(0, 3).join("")}…` : title}</span>
        <span className="edge-full">{title}</span>
      </button>;
    })}
  </div>;
}

export function BrowserCardWindows({ cards, floats, close, jump }: { cards: LocalCard[]; floats: string[]; close: (id: string) => void; jump: (id: string) => void }) {
  if (isTauri()) return null;
  return <>
    <EdgeCards cards={cards} left={false} jump={jump} />
    {floats.map((id, index) => {
      const card = cards.find((entry) => entry.id === id && !entry.deletedAt);
      return card && <CardFloat key={id} card={card} close={() => close(id)} jump={() => jump(id)} index={index} />;
    })}
  </>;
}

export function CardWindow({ kind, storageKey, id }: { kind: string; storageKey: string; id: string }) {
  const { cards } = useLocalCards(storageKey);
  const [left, setLeft] = useState(false);
  useEffect(() => {
    const sync = () => {
      const root = document.documentElement;
      root.dataset.theme = JSON.parse(localStorage.getItem("shimmer.theme") ?? '"starlit_purple_blue"');
      root.dataset.fontSize = JSON.parse(localStorage.getItem("shimmer.fontSize") ?? '"standard"');
    };
    sync();
    window.addEventListener("storage", sync);
    const side = isTauri() && kind === "edge" ? listen<boolean>("shimmer-edge-side", ({ payload }) => setLeft(payload)) : undefined;
    return () => { window.removeEventListener("storage", sync); void side?.then((fn) => fn()).catch(() => {}); };
  }, [kind]);
  const jump = (id: string) => { void emitTo("main", "shimmer-card-jump", { key: storageKey, id }); };
  if (kind === "edge") return <EdgeCards cards={cards} left={left} jump={jump} />;
  const card = cards.find((entry) => entry.id === id && !entry.deletedAt);
  if (!card) return null;
  return <CardFloat card={card} close={() => { void emitTo("main", "shimmer-card-close", { key: storageKey, id }); }} jump={() => jump(id)} />;
}
