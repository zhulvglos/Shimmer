import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { EdgeCards } from "./CardWindows";
import { isUnifiedWorkspace } from "./DesktopDock";
import type { LocalCard } from "./cardStore";

export function WorkspaceFrame({ children, cards, jump, unpin }: {
  children: ReactNode;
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
    if (!unified || !node) return;
    const win = getCurrentWindow();
    let done = false;
    let queued = 0;
    const shape = () => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        const panel = node.querySelector(".app-shell");
        if (!panel) return;
        const railRect = node.querySelector(".workspace-rail")?.getBoundingClientRect();
        const rects = [panel, ...node.querySelectorAll(".workspace-rail .edge-tab")].map((element) => {
          const rect = element.getBoundingClientRect();
          const scale = window.devicePixelRatio;
          const top = element === panel || !railRect ? rect.top : Math.max(rect.top, railRect.top);
          const bottom = element === panel || !railRect ? rect.bottom : Math.min(rect.bottom, railRect.bottom);
          return [Math.floor(rect.left * scale), Math.floor(top * scale),
            Math.ceil(rect.right * scale), Math.ceil(bottom * scale)];
        }).filter(([left, top, right, bottom]) => left < right && top < bottom);
        void invoke("set_workspace_shape", { rects }).catch(() => {});
      });
    };
    const orientation = async () => {
      try {
        const [position, monitor] = await Promise.all([win.innerPosition(), currentMonitor()]);
        const rect = node.querySelector(".app-shell")?.getBoundingClientRect();
        if (done || !monitor || !rect) return;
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
    const listeners = [win.onMoved(orientation), win.onScaleChanged(() => { void orientation(); shape(); })];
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
      for (const handle of listeners) void handle.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [unified, left, pins]);

  if (!unified) return <>{children}</>;
  return <div className="workspace-frame" ref={frame}>
    {children}
    {pins > 0 && <div className={`workspace-rail ${left ? "workspace-rail-left" : "workspace-rail-right"}`}>
      <EdgeCards cards={cards} left={left} jump={jump} unpin={unpin} />
    </div>}
  </div>;
}
