import { useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

export default function NoteBody({ initial, update }: { initial: string; update: (html: string) => void }) {
  const latest = useRef(update);
  latest.current = update;
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: false, codeBlock: false })],
    content: initial,
    editorProps: { attributes: { class: "docarea", "aria-label": "笔记正文", "data-placeholder": "在这里开始写…" } },
    onUpdate: ({ editor }) => latest.current(editor.isEmpty ? "" : editor.getHTML()),
  }, []);
  return <div className="innercard">
    <div className="innertools">
      <button type="button" title="标题" aria-label="标题" onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}>H</button>
      <button type="button" title="加粗" aria-label="加粗" onClick={() => editor?.chain().focus().toggleBold().run()}><b>B</b></button>
      <button type="button" title="斜体" aria-label="斜体" onClick={() => editor?.chain().focus().toggleItalic().run()}><i>I</i></button>
      <button type="button" title="无序列表" aria-label="无序列表" onClick={() => editor?.chain().focus().toggleBulletList().run()}>•</button>
      <button type="button" title="有序列表" aria-label="有序列表" onClick={() => editor?.chain().focus().toggleOrderedList().run()}>1.</button>
    </div>
    <EditorContent editor={editor} />
  </div>;
}

