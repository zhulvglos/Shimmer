import { Node as TiptapNode, type Editor } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ImageChip } from "./InlineImage";

export const imageType = /^image\/(png|jpeg|gif|webp|bmp)$/;
export const maxImageBytes = 8 * 1024 * 1024;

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
