import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type Picture = { source: string; name: string };

function ViewerContent({ picture, close, onReady }: {
  picture?: Picture;
  close: () => void;
  onReady?: () => void;
}) {
  return <>
    <div className="note-viewer-toolbar">
      <span>{picture?.name}</span>
      <button type="button" autoFocus aria-label="关闭图片预览" onClick={close}>×</button>
    </div>
    <div className="note-viewer-canvas">
      {picture?.source ? <img src={picture.source} alt={picture.name}
        onLoad={onReady} onError={onReady} draggable={false} /> : <p>图片无法读取</p>}
    </div>
  </>;
}

export function NativeNoteImageViewer() {
  const [picture, setPicture] = useState<Picture>();
  const shown = useRef(false);
  const show = () => {
    if (shown.current) return;
    shown.current = true;
    void invoke("show_note_image").catch(() => {});
  };
  const close = () => { void getCurrentWindow().close().catch(() => {}); };

  useEffect(() => {
    let live = true;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    void invoke<Picture>("read_note_image").then((result) => {
      if (live) setPicture(result);
    }).catch(() => { if (live) show(); });
    return () => { live = false; document.removeEventListener("keydown", onKey); };
  }, []);

  return <main className="note-viewer note-viewer-native" aria-label="图片预览">
    <ViewerContent picture={picture} close={close} onReady={show} />
  </main>;
}

export function BrowserNoteImageViewer({ picture, close }: { picture: Picture; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className="note-viewer note-viewer-browser" aria-label="图片预览"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <ViewerContent picture={picture} close={close} />
  </dialog>;
}
