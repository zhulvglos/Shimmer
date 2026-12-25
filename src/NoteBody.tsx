import { comboOf, matchesShortcut } from "./shortcuts";
import { useEffect, useRef } from "react";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { NoteImage, pasteNoteImages } from "./NoteImage";
import StarterKit from "@tiptap/starter-kit";

export default function NoteBody({ initial, update, allowImages = true, desktopShortcuts = false, onSave }: { initial: string; update: (html: string) => void; allowImages?: boolean; desktopShortcuts?: boolean; onSave?: () => void }) {
  const latest = useRef({ update, onSave });
  latest.current = { update, onSave };
  const editor: Editor | null = useEditor({
    extensions: [StarterKit.configure({ link: false, codeBlock: false }), ...(allowImages ? [NoteImage] : [])],
    content: initial,
    editorProps: {
      handlePaste: (_view, event) => allowImages && editor ? pasteNoteImages(event, editor) : false,
      handleKeyDown: (_view, event) => {
        if (!desktopShortcuts || !editor || event.isComposing) return false;
        if (latest.current.onSave && matchesShortcut(event, "save-note")) { latest.current.onSave(); return true; }
        if (matchesShortcut(event, "undo")) { editor.commands.undo(); return true; }
        if (matchesShortcut(event, "redo")) { editor.commands.redo(); return true; }
        if (comboOf(event) !== "Enter" && matchesShortcut(event, "newline")) { editor.commands.enter(); return true; }
        return false;
      },
      attributes: { class: "docarea", "aria-label": "笔记正文", "data-placeholder": "在这里开始写…" },
    },
    onUpdate: ({ editor }) => latest.current.update(editor.isEmpty ? "" : editor.getHTML()),
  }, []);
  useEffect(() => {
    if (editor?.isInitialized && !editor.isDestroyed && initial !== (editor.isEmpty ? "" : editor.getHTML())) {
      editor.commands.setContent(initial, { emitUpdate: false });
    }
  }, [editor, initial]);
  const active = useEditorState({ editor, selector: ({ editor }) => ({
    heading: !!editor?.isActive("heading", { level: 3 }),
    bold: !!editor?.isActive("bold"), italic: !!editor?.isActive("italic"),
    bulletList: !!editor?.isActive("bulletList"), orderedList: !!editor?.isActive("orderedList"),
  }) });
  return <div className="innercard">
    <div className="innertools">
      <button type="button" title="标题" aria-label="标题" aria-pressed={active?.heading}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}><span className="hletter">H</span></button>
      <button type="button" title="加粗" aria-label="加粗" aria-pressed={active?.bold}
        onClick={() => editor?.chain().focus().toggleBold().run()}><span className="bletter">B</span></button>
      <button type="button" title="斜体" aria-label="斜体" aria-pressed={active?.italic}
        onClick={() => editor?.chain().focus().toggleItalic().run()}><i className="bletter">I</i></button>
      <button type="button" title="无序列表" aria-label="无序列表" aria-pressed={active?.bulletList}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.1M4 12h.1M4 18h.1" strokeWidth="2.8" />
        </svg>
      </button>
      <button type="button" title="有序列表" aria-label="有序列表" aria-pressed={active?.orderedList}
        onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M10 6h11M10 12h11M10 18h11" />
          <text x="2" y="20" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="800" fontFamily="Segoe UI, sans-serif">
            <tspan x="2" y="7">1</tspan><tspan x="2" y="13.5">2</tspan><tspan x="2" y="20">3</tspan>
          </text>
        </svg>
      </button>
    </div>
    <EditorContent editor={editor} />
  </div>;
}
