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
      <button type="button" title="无序列表" aria-label="无序列表" onClick={() => editor?.chain().focus().toggleBulletList().run()}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M7 5h11M7 10h11M7 15h11"/><circle cx="3" cy="5" r=".7"/><circle cx="3" cy="10" r=".7"/><circle cx="3" cy="15" r=".7"/></svg></button>
      <button type="button" title="有序列表" aria-label="有序列表" onClick={() => editor?.chain().focus().toggleOrderedList().run()}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M8 5h10M8 10h10M8 15h10M2 4l2-1v4m-2 3h2l-2 3h2m-2 1h2l-1 1h1v2H2"/></svg></button>
    </div>
    <EditorContent editor={editor} />
  </div>;
}
