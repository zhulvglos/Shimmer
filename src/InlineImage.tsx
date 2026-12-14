import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BrowserNoteImageViewer } from "./NoteImageViewer";
import { invoke, isTauri } from "@tauri-apps/api/core";

export const imageData = /^data:image\/(png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/;

async function imagePng(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode();
  if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > 24_000_000) throw new Error("图片尺寸太大，无法复制");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error("无法读取图片");
  drawing.drawImage(image, 0, 0);
  return canvas;
}

export function ImageChip({ source, name }: { source: string; name: string }) {
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [menu, setMenu] = useState<{ left: number; top: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [fullPreview, setFullPreview] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(undefined); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [menu]);
  const copy = () => {
    setMenu(undefined);
    setCopyMessage("");
    const png = imagePng(source);
    const action = isTauri() && /Windows/.test(navigator.userAgent)
      ? png.then((canvas) => invoke("copy_note_image", { png: canvas.toDataURL("image/png").split(",")[1] }))
      : navigator.clipboard.write([new ClipboardItem({ "image/png": png.then((canvas) => new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("无法编码图片")), "image/png"))) })]);
    void action.then(() => setCopyMessage("图片已复制")).catch((error: unknown) => {
      setCopyMessage(typeof error === "string" ? error : error instanceof Error ? error.message : "无法复制图片");
    });
  };
  const openPreview = () => {
    setPosition(undefined);
    setMenu(undefined);
    setCopyMessage("");
    if (isTauri()) {
      void invoke("open_note_image", { source, name }).catch((error: unknown) =>
        setCopyMessage(typeof error === "string" ? error : "无法打开全屏图片预览"));
    } else setFullPreview(true);
  };
  if (!imageData.test(source)) return <span>{name}（图片不可用）</span>;
  return <span className="note-image-chip" title="双击全屏查看"
    onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); openPreview(); }}
    onContextMenu={(event) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const panel = event.currentTarget.closest(".app-shell, .card-floating")?.getBoundingClientRect();
    const left = Math.max(panel?.left ?? 0, Math.min(event.clientX || rect.left, (panel?.right ?? window.innerWidth) - 120));
    const top = Math.max(panel?.top ?? 0, Math.min(event.clientY || rect.bottom, (panel?.bottom ?? window.innerHeight) - 42));
    setPosition(undefined);
    setMenu({ left, top });
  }} onMouseEnter={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(264, window.innerWidth - 16);
    const height = Math.min(255, window.innerHeight - 16);
    setPosition({
      left: Math.max(8, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 8)),
      top: rect.top - height >= 18 ? rect.top - height - 10 : Math.max(8, Math.min(rect.bottom + 10, window.innerHeight - height - 8)),
    });
  }} onMouseLeave={() => setPosition(undefined)}>
    <img src={source} alt="" draggable={false} /><span>{name}</span>
    {copyMessage && <span role="status" className="note-image-copy-status">{copyMessage}</span>}
    {menu && createPortal(<div className="note-image-menu" ref={menuRef} style={menu}>
      <button autoFocus type="button" onClick={copy}>复制图片</button>
    </div>, document.body)}
    {fullPreview && createPortal(<BrowserNoteImageViewer picture={{ source, name }} close={() => setFullPreview(false)} />, document.body)}
    {!fullPreview && !menu && position && createPortal(<aside className="note-image-preview" style={position}>
      <img src={source} alt={name} /><small>存本地 · {name}（不上传）</small>
    </aside>, document.body)}
  </span>;
}

const bodyTags = new Set(["p", "strong", "em", "s", "ol", "ul", "li", "br", "h1", "h2", "h3", "blockquote", "code", "hr"]);
export function ReadOnlyNote({ html }: { html: string }) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  function render(node: ChildNode, key: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (!(node instanceof HTMLElement)) return null;
    if (node.matches("span[data-note-image]")) {
      return <ImageChip key={key} source={node.dataset.source ?? ""} name={node.dataset.name ?? "图片"} />;
    }
    const name = node.localName;
    if (name === "br") return <br key={key} />;
    if (name === "hr") return <hr key={key} />;
    const content = Array.from(node.childNodes, render);
    return createElement(bodyTags.has(name) ? name : "span", { key }, content);
  }
  return <div className="float-note-content">{Array.from(body.childNodes, render)}</div>;
}
