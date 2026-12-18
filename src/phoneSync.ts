import type { LocalCard } from "./cardStore";
import { isDeletion, type Entries } from "./nutstoreSync";

const textBlocks = new Set(["P", "DIV", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "LI"]);

function plainText(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  let text = "";
  const endLine = () => {
    if (text && !text.endsWith("\n")) text += "\n";
  };
  const append = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent;
      return;
    }
    if (!(node instanceof Element) || node.matches("script,style")) return;
    if (node.matches("img,[data-note-image]")) {
      endLine();
      text += "[图片]\n";
      return;
    }
    if (node.tagName === "BR") {
      text += "\n";
      return;
    }
    const block = textBlocks.has(node.tagName);
    if (block) endLine();
    const start = text.length;
    node.childNodes.forEach(append);
    if (block && text.length === start) text += "\n";
    if (block) endLine();
  };
  template.content.childNodes.forEach(append);
  return text.trim();
}

export function phoneSyncFile(entries: Entries<LocalCard>) {
  const notes = Object.values(entries)
    .filter((card): card is LocalCard => !isDeletion(card) && !card.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((card) => {
      const memo = card.kind === "memos";
      const lines = card.lines.filter((line) => line.text.trim());
      const checklist = lines.map((line) => `${line.done ? "☑" : "☐"} ${line.text}`).join("\n");
      const text = plainText(card.body);
      const firstLine = (text || lines[0]?.text || "").split(/\r?\n/, 1)[0];
      const title = memo && !card.title.trim() ? Array.from(firstLine).slice(0, 30).join("") : card.title;
      const tags = card.tags;
      const body = [text, checklist].filter(Boolean).join("\n");
      return {
        id: card.id,
        type: memo ? "便签" : "笔记",
        title,
        body: [body, tags.map((tag) => `#${tag}`).join(" ")].filter(Boolean).join("\n\n"),
        updatedAt: new Date(card.updatedAt).toISOString(),
        tags,
      };
    });
  return { version: 1, exportedAt: new Date().toISOString(), notes };
}
