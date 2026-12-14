import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { EdgeCards } from "./CardWindows";
import { isUnifiedWorkspace } from "./DesktopDock";
import type { LocalCard } from "./cardStore";

export function WorkspaceFrame({ children, cards, jump, unpin, maximized, maximizing }: {
  children: ReactNode;
  maximized: boolean;
  maximizing: boolean;
  cards: LocalCard[];
  jump: (id: string) => void;
  unpin: (id: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(true);
  const unified = isUnifiedWorkspace();
  const pins = cards.filter((card) => card.pinned && !card.deletedAt).length;

  useLayoutEffect(() => {
    const node = frame.current;
    if (!unified || !node || maximizing) return;
    const win = getCurrentWindow();
    let done = false;
    let queued = 0;
    const shape = () => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        const panel = node.querySelector(".app-shell");
        if (!panel) return;
        const railRect = !maximized ? node.querySelector(".workspace-rail")?.getBoundingClientRect() : undefined;
        const rects = [panel, ...(railRect ? node.querySelectorAll(".workspace-rail .edge-tab") : [])].map((element) => {
          const rect = element.getBoundingClientRect();
          const scale = window.devicePixelRatio;
          const top = element === panel || !railRect ? rect.top : Math.max(rect.top, railRect.top);
          const bottom = element === panel || !railRect ? rect.bottom : Math.min(rect.bottom, railRect.bottom);
          return [Math.floor(rect.left * scale), Math.floor(top * scale),
            Math.ceil(rect.right * scale), Math.ceil(bottom * scale)];
        }).filter(([left, top, right, bottom]) => left < right && top < bottom);
        void invoke("set_workspace_shape", { rects, radius: maximized ? 0 : Math.round(14 * window.devicePixelRatio) }).catch(() => {});
      });
    };
    const orientation = async () => {
      if (maximized) return;
      try {
        const [position, monitor, minimized] = await Promise.all([win.innerPosition(), currentMonitor(), win.isMinimized()]);
        const rect = node.querySelector(".app-shell")?.getBoundingClientRect();
        if (done || minimized || !monitor || !rect) return;
        const area = monitor.workArea;
        const leftSpace = position.x + rect.left * monitor.scaleFactor - area.position.x;
        const rightSpace = area.position.x + area.size.width - position.x - rect.right * monitor.scaleFactor;
        if (leftSpace < 75 && rightSpace > leftSpace) setLeft(false);
        else if (rightSpace < 75 && leftSpace > rightSpace) setLeft(true);
      } catch { /* Keep the last valid orientation across monitor changes. */ }
    };
    const observer = new ResizeObserver(shape);
    observer.observe(node);
    const rail = node.querySelector(".workspace-rail");
    if (rail) {
      observer.observe(rail);
      rail.querySelectorAll(".edge-tab").forEach((tab) => observer.observe(tab));
      rail.addEventListener("scroll", shape, true);
    }
    window.addEventListener("resize", shape);
    window.addEventListener("shimmer-dock-change", shape);
    window.addEventListener("shimmer-drag-end", orientation);
    const resizeListener = win.onScaleChanged(() => { void orientation(); shape(); });
    shape();
    void orientation();
    return () => {
      done = true;
      cancelAnimationFrame(queued);
      observer.disconnect();
      rail?.removeEventListener("scroll", shape, true);
      window.removeEventListener("resize", shape);
      window.removeEventListener("shimmer-dock-change", shape);
      window.removeEventListener("shimmer-drag-end", orientation);
      void resizeListener.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [unified, left, pins, maximized, maximizing]);

  if (!unified) return <>{children}</>;
  return <div className={`workspace-frame${maximized ? " workspace-maximized" : ""}`} ref={frame}>
    {children}
    {!maximized && (["West", "East", "South", "SouthWest", "SouthEast"] as const).map((direction) =>
      <span key={direction} className={`workspace-resize workspace-resize-${direction.toLowerCase()}`} aria-hidden="true"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          void getCurrentWindow().startResizeDragging(direction).catch(() => {});
        }} />)}
    {pins > 0 && <div hidden={maximized || maximizing} className={`workspace-rail ${left ? "workspace-rail-left" : "workspace-rail-right"}`}>
      <EdgeCards cards={cards} left={left} jump={jump} unpin={unpin} />
    </div>}
  </div>;
}
