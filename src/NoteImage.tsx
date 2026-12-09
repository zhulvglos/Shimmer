import { Node as TiptapNode, type Editor } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const imageType = /^image\/(png|jpeg|gif|webp|bmp)$/;
export const imageData = /^data:image\/(png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const maxImageBytes = 8 * 1024 * 1024;

export function ImageChip({ source, name }: { source: string; name: string }) {
  const [position, setPosition] = useState<{ left: number; top: number }>();
  if (!imageData.test(source)) return <span>{name}（图片不可用）</span>;
  return <span className="note-image-chip" onMouseEnter={(event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(264, window.innerWidth - 16);
    const height = Math.min(220, window.innerHeight - 16);
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(rect.bottom + 5, window.innerHeight - height - 8)),
    });
  }} onMouseLeave={() => setPosition(undefined)}>
    <img src={source} alt="" draggable={false} /><span>{name}</span>
    {position && createPortal(<aside className="note-image-preview" style={position}>
      <img src={source} alt={name} /><small>存本地 · {name}</small>
    </aside>, document.body)}
  </span>;
}

function ImageView({ node }: NodeViewProps) {
  return <NodeViewWrapper as="span" contentEditable={false}>
    <ImageChip source={node.attrs.source} name={node.attrs.name} />
  </NodeViewWrapper>;
}

export const NoteImage = TiptapNode.create({
  name: "noteImage",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    source: { default: "", parseHTML: (element) => element.getAttribute("data-source") },
    name: { default: "图片", parseHTML: (element) => element.getAttribute("data-name") ?? "图片" },
  }),
  parseHTML: () => [{ tag: "span[data-note-image]" }],
  renderHTML: ({ node }) => ["span", { "data-note-image": "", "data-source": node.attrs.source, "data-name": node.attrs.name }],
  addNodeView: () => ReactNodeViewRenderer(ImageView),
});

export function pasteNoteImages(event: ClipboardEvent, editor: Editor) {
  const pictures = Array.from(event.clipboardData?.files ?? []).filter((file) => imageType.test(file.type));
  if (!pictures.length) return false;
  event.preventDefault();
  const position = editor.state.selection.from;
  void Promise.all(pictures.map(async (file) => {
    if (file.size > maxImageBytes) throw new Error("单张图片最大支持 8 MB");
    const source = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("无法读取剪贴板图片"));
      reader.readAsDataURL(file);
    });
    const extension = file.type.split("/")[1].replace("jpeg", "jpg");
    const name = file.name === "image.png" || !file.name
      ? `图片-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}` : file.name;
    return { type: "noteImage", attrs: { source, name } };
  })).then((nodes) => {
    if (!editor.isDestroyed) editor.commands.insertContentAt(Math.min(position, editor.state.doc.content.size), nodes);
  }).catch((error: Error) => window.dispatchEvent(new CustomEvent("shimmer-data-error", { detail: error.message })));
  return true;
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
    const Tag = node.localName as "p";
    const content = Array.from(node.childNodes, render);
    if (!bodyTags.has(Tag)) return <span key={key}>{content}</span>;
    if (Tag as string === "br" || Tag as string === "hr") return <Tag key={key} />;
    return <Tag key={key}>{content}</Tag>;
  }
  return <div className="float-note-content">{Array.from(body.childNodes, render)}</div>;
}
