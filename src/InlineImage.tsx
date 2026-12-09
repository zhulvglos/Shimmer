import { createElement, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const imageData = /^data:image\/(png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function ImageChip({ source, name }: { source: string; name: string }) {
  const [position, setPosition] = useState<{ left: number; top: number }>();
  if (!imageData.test(source)) return <span>{name}（图片不可用）</span>;
  return <span className="note-image-chip" onMouseEnter={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(264, window.innerWidth - 16);
    const height = Math.min(255, window.innerHeight - 16);
    setPosition({
      left: Math.max(8, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 8)),
      top: rect.top - height >= 18 ? rect.top - height - 10 : Math.max(8, Math.min(rect.bottom + 10, window.innerHeight - height - 8)),
    });
  }} onMouseLeave={() => setPosition(undefined)}>
    <img src={source} alt="" draggable={false} /><span>{name}</span>
    {position && createPortal(<aside className="note-image-preview" style={position}>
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
