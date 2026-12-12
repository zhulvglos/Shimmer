import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emit, emitTo } from "@tauri-apps/api/event";
import { WebviewWindow, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { currentMonitor, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import type { useRecording } from "./recordings";

const LABEL = "shimmer-captions";
type CaptionPayload = { lines: string[]; draft: string };

function payloadOf(recording: ReturnType<typeof useRecording>): CaptionPayload {
  return {
    lines: recording.captions.slice(-2).map((line) => line.text),
    draft: recording.draftCaption,
  };
}

/* Main-window side: while live captions run, keep a transparent always-on-top
   subtitle bar at the bottom of the screen so captions stay readable over
   other pages and apps. Closing it only hides the bar for this recording. */
export function useCaptionOverlay(recording: ReturnType<typeof useRecording>) {
  const winRef = useRef<WebviewWindow | null>(null);
  const dismissed = useRef(false);
  const latest = useRef(recording);
  latest.current = recording;
  const showing = recording.active && recording.captionState !== "off";

  useEffect(() => {
    if (!recording.active) dismissed.current = false;
  }, [recording.active]);

  useEffect(() => {
    if (!isTauri()) return;
    const main = getCurrentWebviewWindow();
    const unlisteners = [
      main.listen("shimmer-captions-request", () => {
        void emitTo(LABEL, "shimmer-captions-content", payloadOf(latest.current)).catch(() => {});
      }),
      main.listen("shimmer-captions-close", () => {
        dismissed.current = true;
        const win = winRef.current;
        winRef.current = null;
        void win?.close().catch(() => {});
      }),
    ];
    return () => { unlisteners.forEach((pending) => void pending.then((unlisten) => unlisten()).catch(() => {})); };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    if (!showing || dismissed.current) {
      const win = winRef.current;
      winRef.current = null;
      void win?.close().catch(() => {});
      return;
    }
    if (winRef.current) {
      void emitTo(LABEL, "shimmer-captions-content", payloadOf(recording)).catch(() => {});
      return;
    }
    let cancelled = false;
    void (async () => {
      const monitor = await currentMonitor().catch(() => null);
      const area = monitor?.workArea;
      const scale = monitor?.scaleFactor ?? 1;
      const width = area ? Math.min(920, Math.round(area.size.width / scale * 0.82)) : 760;
      const height = 118;
      const win = new WebviewWindow(LABEL, {
        url: "index.html?cardWindow=captions",
        width, height,
        decorations: false, transparent: true, shadow: false,
        alwaysOnTop: true, skipTaskbar: true, visible: false, focus: false,
        resizable: false, maximizable: false, minimizable: false,
      });
      winRef.current = win;
      void win.once("tauri://created", () => {
        if (cancelled || winRef.current !== win) { void win.close().catch(() => {}); return; }
        void (async () => {
          if (area) {
            const x = Math.round((area.position.x + (area.size.width - width * scale) / 2) / scale);
            const y = Math.round((area.position.y + area.size.height) / scale) - height - 42;
            await win.setPosition(new LogicalPosition(x, y)).catch(() => {});
            await win.setSize(new LogicalSize(width, height)).catch(() => {});
          }
          await win.show().catch(() => {});
          void emitTo(LABEL, "shimmer-captions-content", payloadOf(latest.current)).catch(() => {});
        })();
      });
      void win.once("tauri://error", () => { if (winRef.current === win) winRef.current = null; });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, recording.captions, recording.draftCaption]);

  useEffect(() => () => { void winRef.current?.close().catch(() => {}); }, []);
}

/* Overlay-window side: movie-style subtitles on a transparent background.
   Hovering reveals a close button; dragging moves the bar. */
export function CaptionOverlayWindow() {
  const [payload, setPayload] = useState<CaptionPayload>({ lines: [], draft: "" });
  useEffect(() => {
    document.body.classList.add("caption-overlay-body");
    const win = getCurrentWebviewWindow();
    const pending = win.listen<CaptionPayload>("shimmer-captions-content", ({ payload: next }) => setPayload(next));
    void emit("shimmer-captions-request").catch(() => {});
    return () => { void pending.then((unlisten) => unlisten()).catch(() => {}); };
  }, []);
  const lines = payload.draft ? [...payload.lines.slice(-1), payload.draft] : payload.lines;
  return <div className="caption-overlay" data-tauri-drag-region>
    <button type="button" className="caption-overlay-close" aria-label="关闭悬浮字幕"
      onClick={() => void emit("shimmer-captions-close").catch(() => {})}>×</button>
    {lines.length
      ? lines.map((line, index) => <p key={index} data-tauri-drag-region>{line}</p>)
      : <p className="caption-overlay-waiting" data-tauri-drag-region>实时字幕已开启，等你开始说话…</p>}
  </div>;
}
