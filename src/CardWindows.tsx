import { matchesShortcut, remapTextHistory, shortcutFor } from "./shortcuts";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo, TauriEvent } from "@tauri-apps/api/event";
import { WebviewWindow, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { currentMonitor, getCurrentWindow, LogicalPosition } from "@tauri-apps/api/window";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { clearAttachedStrip, isUnifiedWorkspace, isMovingWindow, positionAttachedWindows, revealDockedWindow, setAttachedStrip, setStripHover, widthOfStrip } from "./DesktopDock";
import { cardTitle, type LocalCard } from "./cardStore";

import { CardLines } from "./LocalCards";
import { ReadOnlyNote } from "./InlineImage";

const EditNote = lazy(() => import("./NoteBody"));
type FloatEdit = Pick<LocalCard, "title" | "body" | "lines">;

const edgeWidth = widthOfStrip;
const edgeHeight = 296;
type OverlayAction = { label: string; id?: string };
type Snapshot = { cards: LocalCard[]; theme: string | null; fontSize: string | null };
type Overlay = { win: WebviewWindow; kind: "edge" | "float"; id?: string; painted: boolean; timer: number; draftTitle?: string };

function renderSnapshot(overlay: Overlay, cards: LocalCard[]) {
  const visibleCards = cards.filter((card) => !card.deletedAt && (overlay.kind === "edge" ? card.pinned : card.id === overlay.id));
  return emitTo(overlay.win.label, "shimmer-overlay-content", {
    cards: visibleCards,
    theme: document.documentElement.dataset.theme ?? null,
    fontSize: document.documentElement.dataset.fontSize ?? null,
  } satisfies Snapshot);
}

async function windowOrigin() {
  const win = getCurrentWindow();
  const [position, size, scale, monitor] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor(), currentMonitor()]);
  const area = monitor?.workArea;
  const leftSpace = area ? position.x - area.position.x : edgeWidth * scale;
  const rightSpace = area ? area.position.x + area.size.width - position.x - size.width : edgeWidth * scale;
  const left = leftSpace > rightSpace;
  return { position, size, scale, area, left, visible: await win.isVisible() && !await win.isMinimized() };
}

export function useCardWindows(key: string, cards: LocalCard[], enabled: boolean, jump: (id: string) => void, unpin: (id: string) => void, save: (id: string, changes: Partial<FloatEdit>) => boolean, showError: (message: string) => void) {
  const [floats, setFloats] = useState<string[]>([]);
  const windows = useRef(new Map<string, Overlay>());
  const latest = useRef(cards);
  latest.current = cards;
  const request = useRef({ key, enabled });
  request.current = { key, enabled };
  const held = useRef<string[]>([]);
  const update = (ids: string[]) => { held.current = ids; setFloats(ids); };
  const dispose = (label: string) => {
    const item = windows.current.get(label);
    if (!item) return;
    window.clearTimeout(item.timer);
    windows.current.delete(label);
    clearAttachedStrip(label);
    void item.win.close().catch(() => {});
  };
  const closeFloat = (id: string) => {
    update(held.current.filter((item) => item !== id));
    for (const [label, item] of windows.current) if (item.id === id) dispose(label);
  };
  const register = (win: WebviewWindow, kind: Overlay["kind"], id?: string) => {
    const overlay: Overlay = { win, kind, id, painted: false, timer: window.setTimeout(() => {
      if (id) closeFloat(id);
      else dispose(win.label);
      showError(kind === "edge" ? "贴边条内容加载失败，请取消贴边后重试" : "浮贴内容加载失败，请重试");
    }, 12000) };
    windows.current.set(win.label, overlay);
    void win.once("tauri://created", () => {
      if (!windows.current.has(win.label)) void win.close().catch(() => {});
      else void win.once(TauriEvent.WINDOW_DESTROYED, () => {
        if (windows.current.get(win.label) !== overlay) return;
        window.clearTimeout(overlay.timer);
        windows.current.delete(win.label);
        if (id) update(held.current.filter((item) => item !== id));
      }).catch(() => {});
    });
    void win.once("tauri://error", () => {
      if (!windows.current.has(win.label)) return;
      if (id) closeFloat(id);
      else dispose(win.label);
      showError(kind === "edge" ? "无法打开贴边条" : "无法打开浮贴");
    });
    return overlay;
  };
  useEffect(() => {
    update([]);
    for (const label of windows.current.keys()) dispose(label);
  }, [key, enabled]);
  useEffect(() => {
    for (const id of held.current) if (!cards.some((card) => card.id === id && !card.deletedAt)) closeFloat(id);
    for (const overlay of windows.current.values()) {
      if (overlay.painted) void renderSnapshot(overlay, cards).catch(() => {});
    }
  }, [cards]);

  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const observer = new MutationObserver(() => {
      for (const overlay of windows.current.values()) {
        if (overlay.painted) void renderSnapshot(overlay, latest.current).catch(() => {});
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-font-size"] });
    return () => observer.disconnect();
  }, [enabled]);

  const raiseFloats = () => invoke<void>("raise_floating_cards", {
    labels: Array.from(windows.current.values()).filter((overlay) => overlay.kind === "float" && overlay.painted)
      .map((overlay) => overlay.win.label),
  });

  const onSave = useRef(save);
  onSave.current = save;
  const onJump = useRef(jump);
  onJump.current = jump;
  const onUnpin = useRef(unpin);
  onUnpin.current = unpin;
  useEffect(() => {
    if (!isTauri()) return;
    const main = getCurrentWebviewWindow();
    const handlers: Promise<UnlistenFn>[] = [
      main.listen<OverlayAction>("shimmer-overlay-request", ({ payload }) => {
        const overlay = windows.current.get(payload.label);
        if (enabled && overlay) void renderSnapshot(overlay, latest.current).catch(() => {});
      }),
      main.listen<OverlayAction & { inside: boolean }>("shimmer-edge-hover", ({ payload }) => {
        if (enabled && windows.current.get(payload.label)?.kind === "edge") setStripHover(payload.label, payload.inside);
      }),
      main.listen<OverlayAction>("shimmer-overlay-painted", ({ payload }) => {
        const overlay = windows.current.get(payload.label);
        if (!enabled || !overlay || overlay.painted) return;
        overlay.painted = true;
        window.clearTimeout(overlay.timer);
        if (overlay.kind === "edge") window.dispatchEvent(new Event("shimmer-edge-ready"));
        if (overlay.kind === "float") void overlay.win.show().then(raiseFloats).catch(() => {
          if (overlay.id) closeFloat(overlay.id);
          showError("无法显示浮贴");
        });
      }),
      main.listen<OverlayAction>("shimmer-card-jump", ({ payload }) => {
        if (!windows.current.has(payload.label) || !enabled || !payload.id) return;
        onJump.current(payload.id);
        void revealDockedWindow().then(() => main.unminimize()).then(() => main.show()).then(() => main.setFocus()).catch(() => {});
      }),
      main.listen<OverlayAction>("shimmer-edge-unpin", ({ payload }) => {
        if (enabled && windows.current.get(payload.label)?.kind === "edge" && payload.id &&
            latest.current.some((card) => card.id === payload.id && card.pinned && !card.deletedAt)) {
          onUnpin.current(payload.id);
        }
      }),
      main.listen<OverlayAction & { title: string | null }>("shimmer-float-dirty", ({ payload }) => {
        const overlay = windows.current.get(payload.label);
        if (enabled && overlay?.kind === "float" && overlay.id === payload.id) {
          overlay.draftTitle = typeof payload.title === "string" ? payload.title : undefined;
        }
      }),
      main.listen<OverlayAction & { changes: Partial<FloatEdit> }>("shimmer-float-save", ({ payload }) => {
        const overlay = windows.current.get(payload.label);
        if (!enabled || overlay?.kind !== "float" || !overlay.id || overlay.id !== payload.id) return;
        const card = latest.current.find((item) => item.id === overlay.id && !item.deletedAt);
        const { title, lines, body } = payload.changes;
        if (!card || typeof title !== "string") return;
        if (card.kind === "notes" && typeof body === "string") onSave.current(card.id, { title, body });
        if (card.kind === "memos" && Array.isArray(lines) && lines.every((line) =>
          typeof line?.text === "string" && typeof line.done === "boolean")) onSave.current(card.id, { title, lines });
      }),
      main.listen<OverlayAction>("shimmer-card-close", ({ payload }) => {
        const overlay = windows.current.get(payload.label);
        if (overlay?.id) closeFloat(overlay.id);
      }),
    ];
    return () => { for (const pending of handlers) void pending.then((unlisten) => unlisten()).catch(() => {}); };
  }, [key, enabled, showError]);

  const hasPins = cards.some((card) => card.pinned && !card.deletedAt);
  useEffect(() => {
    if (!enabled || !hasPins || !isTauri() || isUnifiedWorkspace()) return;
    let live = true;
    let busy = false;
    let pending = false;
    let showing = false;
    let orientation: boolean | undefined;
    let visibilityCheck = 0;
    const edge = new WebviewWindow(`shimmer-edge-${crypto.randomUUID()}`, {
      url: "index.html?cardWindow=edge", parent: "main", title: "闪念贴边条", width: edgeWidth, height: edgeHeight,
      decorations: false, transparent: true, shadow: false, alwaysOnTop: true, skipTaskbar: true, visible: false, focus: false, resizable: false,
    });
    register(edge, "edge");
    const follow = async () => {
      if (!live || !windows.current.get(edge.label)?.painted) return;
      if (busy) { pending = true; return; }
      const hidden = !!document.documentElement.dataset.dockedEdge;
      if (isMovingWindow()) return;
      busy = true;
      try {
        const { left, visible } = await windowOrigin();
        if (!live) return;
        if (!visible || hidden || document.documentElement.dataset.dockedEdge || await main.isMaximized()) {
          if (showing) await edge.hide();
          showing = false;
          return;
        }
        if (isMovingWindow()) return;
        setAttachedStrip(edge.label, left);
        if (orientation !== left) {
          await emitTo(edge.label, "shimmer-edge-side", left);
          orientation = left;
        }
        await positionAttachedWindows();
        if (live && !showing) { await edge.show(); showing = true; await raiseFloats(); }
      } catch {
        // Keep the saved pinned cards available in the main list if the native window is unavailable.
      } finally {
        busy = false;
        if (pending) { pending = false; void follow(); }
      }
    };
    const updateVisibility = () => {
      void follow();
      window.clearTimeout(visibilityCheck);
      visibilityCheck = window.setTimeout(follow, 120);
    };
    const main = getCurrentWindow();
    const listeners = [
      main.onMoved(follow), main.onResized(follow), main.onScaleChanged(follow), main.onFocusChanged(updateVisibility),
    ];
    const onDockChange = () => {
      void follow();
      if (!document.documentElement.dataset.dockedEdge) void raiseFloats().catch(() => {});
    };
    window.addEventListener("shimmer-dock-change", onDockChange);
    const events = ["shimmer-edge-ready", "shimmer-drag-end"];
    for (const event of events) window.addEventListener(event, follow);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      live = false;
      window.clearTimeout(visibilityCheck);
      window.removeEventListener("shimmer-dock-change", onDockChange);
      for (const event of events) window.removeEventListener(event, follow);
      document.removeEventListener("visibilitychange", updateVisibility);
      for (const listener of listeners) void listener.then((remove) => remove()).catch(() => {});
      dispose(edge.label);
    };
  }, [key, hasPins, enabled, showError]);

  const toggleFloat = async (id: string) => {
    if (held.current.includes(id)) { closeFloat(id); return; }
    if (held.current.length >= 2) { showError("最多同时浮贴 2 张"); return; }
    update([...held.current, id]);
    if (!isTauri()) return;
    try {
      const { position, size, scale, area, left: edgeOnLeft } = await windowOrigin();
      if (request.current.key !== key || !request.current.enabled || !held.current.includes(id)) return;
      const left = area?.position.x ?? position.x;
      const top = area?.position.y ?? position.y;
      const step = (held.current.indexOf(id) + 1) * 24 * scale;
      const rightOfMain = position.x + size.width + step;
      const leftOfMain = position.x - 260 * scale - step;
      const rightOfEdge = rightOfMain + edgeWidth * scale;
      const maxX = area ? left + area.size.width - 260 * scale : rightOfEdge;
      const maxY = area ? top + area.size.height - 220 * scale : position.y + size.height;
      let idealX = rightOfMain;
      let idealY = position.y + step + 70 * scale;
      if (!edgeOnLeft) {
        // Place the two windows on separate sides when possible. A window
        // snapped to the left still leaves room for its edge strip on the right.
        if (leftOfMain >= left) idealX = leftOfMain;
        else if (rightOfEdge <= maxX) idealX = rightOfEdge;
        else idealY = Math.min(maxY, position.y + (112 + edgeHeight) * scale + step);
      }
      const x = Math.max(left, Math.min(idealX, maxX));
      const y = Math.max(top, Math.min(idealY, maxY));
      const child = new WebviewWindow(`shimmer-float-${crypto.randomUUID()}`, {
        url: "index.html?cardWindow=float", title: "闪念浮贴", width: 260, height: 220,
        x: x / scale, y: y / scale, minWidth: 220, minHeight: 160, maxWidth: 960, maxHeight: 1000,
        alwaysOnTop: true, skipTaskbar: true, decorations: false, transparent: false, visible: false, resizable: true, maximizable: false,
      });
      register(child, "float", id);
    } catch {
      closeFloat(id);
      showError("无法打开浮贴");
    }
  };
  const unsavedFloats = () => Array.from(windows.current.values()).flatMap(({ id, draftTitle }) =>
    id !== undefined && draftTitle !== undefined ? [{ id, title: draftTitle }] : []);
  const focusFloat = async (id: string) => {
    const overlay = Array.from(windows.current.values()).find((item) => item.id === id && item.kind === "float");
    if (!overlay) throw new Error("这张浮贴已关闭，请重新同步");
    await overlay.win.show();
    await overlay.win.setFocus();
  };
  return { floats, toggleFloat, closeFloat, raiseFloats, unsavedFloats, focusFloat };
}

function CardFloat({ card, close, jump, save, onDirty, index = 0 }: {
  card: LocalCard; close: () => void; jump: () => void; save: (changes: FloatEdit) => void; onDirty?: (title: string | null) => void; index?: number;
}) {
  const [edit, setEdit] = useState<FloatEdit | null>(null);
  const draft = useRef<FloatEdit | null>(null);
  const dirty = useRef(false);
  const memo = card.kind === "memos";
  const startEdit = () => {
    if (draft.current) return;
    draft.current = { title: card.title, body: card.body, lines: card.lines };
    setEdit(draft.current);
  };
  const change = (changes: Partial<FloatEdit>) => {
    if (!draft.current) return;
    draft.current = { ...draft.current, ...changes };
    setEdit(draft.current);
    if (!memo && (!dirty.current || changes.title !== undefined)) onDirty?.(draft.current.title);
    dirty.current = !memo;
    if (memo) save(draft.current);
  };
  const commitEdit = () => {
    if (!draft.current) return;
    save(draft.current);
    dirty.current = false;
    onDirty?.(null);
    draft.current = null;
    setEdit(null);
  };
  const stop = () => {
    if (!dirty.current || window.confirm("这张浮贴有未保存的修改。关闭并放弃修改？")) close();
  };
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; baseX: number; baseY: number } | null>(null);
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
      <span>{card.kind === "memos" ? "便签" : "笔记"} · 置顶浮贴</span>
      <button type="button" aria-label="收回浮贴" onClick={stop}>×</button>
    </header>
    <div className="card-floating-body" onPointerMove={(event) => {
      const body = event.currentTarget;
      body.dataset.scrollbar = String(body.getBoundingClientRect().right - event.clientX <= 18);
    }} onPointerLeave={(event) => { delete event.currentTarget.dataset.scrollbar; }} onDoubleClick={(event) => {
      if (!(event.target as HTMLElement).closest("button, .note-image-chip")) startEdit();
    }} onKeyDown={(event) => {
      if (!event.defaultPrevented && !event.nativeEvent.isComposing && matchesShortcut(event, "save-note") && draft.current) {
        event.preventDefault();
        commitEdit();
      } else if (!event.nativeEvent.isComposing) remapTextHistory(event);
    }}>
      {edit ? <>
        <input aria-label={memo ? "浮贴便签标题" : "浮贴笔记标题"} autoFocus value={edit.title} onChange={(event) => change({ title: event.target.value })} />
        {memo ? <CardLines desktopShortcuts lines={edit.lines} update={(lines) => change({ lines })} /> :
          <Suspense fallback={null}><EditNote desktopShortcuts onSave={commitEdit} initial={edit.body} update={(body) => change({ body })} /></Suspense>}
        {!memo && <small>{shortcutFor("save-note")} 保存</small>}
      </> : <>
      <button className="float-card-title" type="button" onClick={jump} title="在闪念中打开">{cardTitle(card)}</button>
      {card.kind === "memos" ? card.lines.filter((line) => line.text.trim()).map((line, i) =>
        <div key={i} className={`float-line${line.done ? " done" : ""}`}>
          <span className="float-check" role="img" aria-label={line.done ? "已完成" : "未完成"}>{line.done ? "✓" : ""}</span>
          <span>{line.text}</span>
        </div>) : <ReadOnlyNote html={card.body} />}
      {card.reminderAt && <div className="float-reminder">提醒 {new Intl.DateTimeFormat("zh-CN", {
        month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(card.reminderAt)}</div>}
      </>}
    </div>
    {isTauri() && (["West", "East", "South", "SouthWest", "SouthEast"] as const).map((direction) =>
      <span key={direction} className={`float-resize float-resize-${direction.toLowerCase()}`} aria-hidden="true"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          void getCurrentWindow().startResizeDragging(direction).catch(() => {});
        }} />)}
  </article>;
}

export function EdgeCards({ cards, left, jump, unpin, hover }: { cards: LocalCard[]; left: boolean; jump: (id: string) => void; unpin: (id: string) => void; hover?: (inside: boolean) => void }) {
  return <div className={`card-edge-list${left ? " left" : ""}`}>
    {cards.filter((card) => card.pinned && !card.deletedAt).map((card) => {
      const title = cardTitle(card);
      const chars = Array.from(title);
      return <div className="edge-tab" key={card.id} onPointerEnter={() => hover?.(true)} onPointerLeave={() => hover?.(false)}>
        <button type="button" className="edge-open"
          aria-label={`打开贴边卡片 ${title}`} onClick={() => jump(card.id)}>
          <span className="edge-short">{chars.length > 3 ? `${chars.slice(0, 3).join("")}…` : title}</span>
          <span className="edge-full">{title}</span>
        </button>
        <button type="button" className="edge-unpin" aria-label={`取消贴边：${title}`} onClick={() => unpin(card.id)}>×</button>
      </div>;
    })}
  </div>;
}

export function BrowserCardWindows({ cards, floats, close, jump, unpin, save }: { cards: LocalCard[]; floats: string[]; close: (id: string) => void; jump: (id: string) => void; unpin: (id: string) => void; save: (id: string, edit: FloatEdit) => boolean }) {
  if (isTauri()) return null;
  return <>
    <EdgeCards cards={cards} left={true} jump={jump} unpin={unpin} />
    {floats.map((id, index) => {
      const card = cards.find((entry) => entry.id === id && !entry.deletedAt);
      return card && <CardFloat key={id} card={card} save={(edit) => { save(id, edit); }} close={() => close(id)} jump={() => jump(id)} index={index} />;
    })}
  </>;
}

export function CardWindow({ kind }: { kind: "edge" | "float" }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [left, setLeft] = useState(false);
  const label = getCurrentWebviewWindow().label;
  useEffect(() => {
    const child = getCurrentWebviewWindow();
    let alive = true;
    let timer: number | undefined;
    let unlisten: UnlistenFn | undefined;
    const request = () => { void emitTo("main", "shimmer-overlay-request", { label }).catch(() => {}); };
    void child.listen<Snapshot>("shimmer-overlay-content", ({ payload }) => {
      if (!payload.cards.length || !alive) return;
      window.clearInterval(timer);
      const root = document.documentElement;
      root.dataset.theme = payload.theme ?? "starlit_purple_blue";
      root.dataset.fontSize = payload.fontSize ?? "standard";
      setSnapshot(payload);
    }).then((remove) => {
      if (!alive) { remove(); return; }
      unlisten = remove;
      request();
      timer = window.setInterval(request, 250);
    }).catch(() => {});
    const side = kind === "edge" ? child.listen<boolean>("shimmer-edge-side", ({ payload }) => setLeft(payload)) : undefined;
    return () => {
      alive = false;
      window.clearInterval(timer);
      unlisten?.();
      void side?.then((fn) => fn()).catch(() => {});
    };
  }, [kind, label]);
  useEffect(() => {
    if (snapshot) void emitTo("main", "shimmer-overlay-painted", { label }).catch(() => {});
  }, [label, snapshot]);
  const jump = (id: string) => { void emitTo("main", "shimmer-card-jump", { label, id }); };
  if (!snapshot) return null;
  if (kind === "edge") return <EdgeCards cards={snapshot.cards} left={left} jump={jump}
    hover={(inside) => { void emitTo("main", "shimmer-edge-hover", { label, inside }).catch(() => {}); }}
    unpin={(id) => { void emitTo("main", "shimmer-edge-unpin", { label, id }); }} />;
  const card = snapshot.cards[0];
  return <CardFloat card={card} onDirty={(title) => { void emitTo("main", "shimmer-float-dirty", { label, id: card.id, title }); }} save={(changes) => { void emitTo("main", "shimmer-float-save", { label, id: card.id, changes }); }} close={() => { void emitTo("main", "shimmer-card-close", { label }); }} jump={() => jump(card.id)} />;
}
