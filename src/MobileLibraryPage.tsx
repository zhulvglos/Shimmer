import { lazy, Suspense, useRef, useState } from "react";
import { cardTitle, type CardKind, type LocalCard } from "./cardStore";
import { CardLines, noteText } from "./LocalCards";
import { hasImagePlaceholders, openMobileLibrary, signOutMobile, syncMobileLibrary, type LibraryBinding } from "./mobileLibrary";
import { syncCards, type Entries } from "./nutstoreSync";
import { useMobileLibrarySync } from "./useMobileLibrarySync";
import { BrandLogo } from "./BrandLogo";
import { MobileAuthForm } from "./MobileAuthForm";
import "./styles/mobile-library.css";

const Editor = lazy(() => import("./NoteBody"));
const sessionKey = "shimmer.mobile-test-session";
type Session = { code: string; id: string };
type CachedLibrary = { cards: LocalCard[]; base: LibraryBinding["base"] };
const empty = (): CachedLibrary => ({ cards: [], base: {} });

function restore<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T ?? fallback; }
  catch { return fallback; }
}


const dayLabel = (time: number) => new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" }).format(time);
const stampLabel = (time: number) => new Intl.DateTimeFormat("zh-CN", {
  month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
}).format(time);
const previewText = (card: LocalCard) => (card.kind === "memos"
  ? card.lines.filter((line) => line.text.trim()).map((line) => `${line.done ? "☑" : "☐"} ${line.text}`).join(" ")
  : noteText(card.body)).replace(/\s+/g, " ").trim();
const wordCount = (card: LocalCard) => previewText(card).replace(/\s/g, "").length;

function CardMeta({ card }: { card: LocalCard }) {
  const done = card.lines.filter((line) => line.done).length;
  const total = card.lines.filter((line) => line.text.trim()).length;
  return <span className="mobile-card-meta">
    {card.kind === "memos" && <span className="mobile-card-count">☑{done}/{total}</span>}
    {card.tags.map((tag) => <span key={tag} className="mobile-tag">{tag}</span>)}
    {card.kind === "notes" && <span>约 {wordCount(card)} 字</span>}
    {card.reminderAt && <span className="mobile-reminder">{stampLabel(card.reminderAt)} 🔔</span>}
  </span>;
}

export default function MobileLibraryPage() {
  const [session, setSession] = useState(() => restore<Session | null>(sessionKey, null));
  const [library, setLibrary] = useState(() => session ? restore(`shimmer.mobile-library:${session.id}`, empty()) : empty());
  const current = useRef(library);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<CardKind>("memos");
  const [trash, setTrash] = useState(false);
  const [draft, setDraft] = useState<LocalCard | null>(null);
  const pending = useRef(false);

  const store = (id: string, value: CachedLibrary) => {
    localStorage.setItem(`shimmer.mobile-library:${id}`, JSON.stringify(value));
    current.current = value;
    setLibrary(value);
  };

  const { status, sync, busy: syncing } = useMobileLibrarySync(session?.id, async () => {
    if (!session || pending.current) return false;
    await syncMobileLibrary(session.code, session.id, () => {
      if (pending.current) throw new Error("正在编辑");
      const entries: Entries<LocalCard> = Object.fromEntries(current.current.cards.map((card) => [card.id, card]));
      return { entries, base: current.current.base };
    }, async ({ entries }, binding) => store(session.id, { cards: syncCards(entries, []), base: binding.base }));
    return true;
  });

  const authenticated = async (value: string) => {
    const remote = await openMobileLibrary(value);
    const cached = restore(`shimmer.mobile-library:${remote.id}`, empty());
    await syncMobileLibrary(value, remote.id, () => ({
      entries: Object.fromEntries(cached.cards.map((card) => [card.id, card])),
      base: cached.base,
    }), async ({ entries }, binding) => store(remote.id, { cards: syncCards(entries, []), base: binding.base }), remote);
    const next = { code: value, id: remote.id };
    localStorage.setItem(sessionKey, JSON.stringify(next));
    setSession(next);
  };

  const edit = (card: LocalCard | null) => {
    pending.current = !!card;
    setError("");
    setDraft(card);
  };
  const create = () => {
    const now = Date.now();
    edit({ id: crypto.randomUUID(), kind, title: "", lines: [{ text: "", done: false }],
      body: "", tags: [], createdAt: now, updatedAt: now });
  };
  const save = (card: LocalCard) => {
    if (!session) return;
    const existing = current.current.cards.find(({ id }) => id === card.id);
    const updated = { ...card, updatedAt: Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1) };
    try {
      store(session.id, { ...current.current, cards: [updated, ...current.current.cards.filter(({ id }) => id !== updated.id)] });
      edit(null);
    } catch { setError("手机存储不足。本次编辑仍在，请重试保存。"); }
  };

  const purge = (targets: LocalCard[]) => {
    if (!session || !targets.length) return;
    if (!window.confirm(targets.length > 1 ? `彻底删除回收站全部 ${targets.length} 条？删除后无法恢复。` : "彻底删除这一条？删除后无法恢复。")) return;
    const ids = new Set(targets.map((card) => card.id));
    store(session.id, { ...current.current, cards: current.current.cards.map((card) =>
      ids.has(card.id) ? { ...card, deletedAt: Date.now() - 31 * 86400000, updatedAt: Date.now() } : card) });
  };

  if (!session) return <main className="mobile-library mobile-login">
    <div className="mobile-brand"><BrandLogo size={30} /><span>闪念</span></div>
    <div className="mobile-login-card">
      <h1>手机同步</h1>
      <MobileAuthForm variant="mobile" submitLabel="登录并同步" onAuthenticated={authenticated} />
    </div>
  </main>;

  const logOut = async () => {
    try {
      await signOutMobile();
      localStorage.removeItem(sessionKey);
      setSession(null);
      setLibrary(empty());
    } catch { setError("退出失败，请重试。"); }
  };

  const cards = library.cards.filter((card) => trash
    ? !!card.deletedAt && Date.now() - card.deletedAt < 30 * 86400000
    : card.kind === kind && !card.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const imageNote = !!draft && hasImagePlaceholders(draft.body);
  return <main className="mobile-library">
    <header className="mobile-top">
      <div className="mobile-brand"><BrandLogo size={26} /><span>闪念</span></div>
      {draft ? <button type="button" className="mobile-ghost" onClick={() => edit(null)}>返回</button> :
        <div className="mobile-top-actions"><span role="status">{status}</span>
          <button type="button" className="mobile-primary" disabled={syncing} onClick={() => void sync()}>{syncing ? "同步中…" : "同步"}</button>
          <button type="button" className="mobile-ghost" disabled={syncing} onClick={() => void logOut()}>退出</button>
        </div>}
    </header>
    {draft ? <section className="mobile-edit">
      <h1>{draft.kind === "notes" ? "编辑笔记" : "编辑便签"} <span className="mobile-card-side">{draft.favorite ? "★" : "☆"} {dayLabel(draft.updatedAt)}</span></h1>
      <CardMeta card={draft} />
      <input id="mobile-title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      {draft.kind === "memos" ? <CardLines lines={draft.lines} update={(lines) => setDraft({ ...draft, lines })} /> :
        imageNote ? <>
          <p className="mobile-editor-hint">这篇笔记含图片，正文请在电脑上编辑。</p>
          <div className="mobile-readonly">{noteText(draft.body)}</div>
        </> : <Suspense fallback={<p>正在打开编辑器…</p>}>
          <Editor initial={draft.body} update={(body) => setDraft({ ...draft, body })} allowImages={false} />
        </Suspense>}
      <p className="mobile-card-stamp">上次修改 {stampLabel(draft.updatedAt)}</p>
      {error && <p role="alert">{error}</p>}
      <div className="mobile-edit-actions">
        {current.current.cards.some(({ id }) => id === draft.id) &&
          <button type="button" className="mobile-trash" onClick={() => save({ ...draft, deletedAt: Date.now() })}>移入回收站</button>}
        <button type="button" className="mobile-primary" onClick={() => save(draft)}>保存</button>
      </div>
    </section> : <>
      <nav aria-label="内容" className="mobile-tabs">
        <button type="button" aria-pressed={!trash && kind === "memos"} onClick={() => { setKind("memos"); setTrash(false); }}>便签</button>
        <button type="button" aria-pressed={!trash && kind === "notes"} onClick={() => { setKind("notes"); setTrash(false); }}>笔记</button>
        <button type="button" aria-pressed={trash} onClick={() => setTrash(!trash)}>回收站</button>
      </nav>
      <section className="mobile-list">
        <div className="mobile-list-heading">
          {!trash && <h1>{kind === "notes" ? "笔记" : "便签"}</h1>}
          {trash
            ? <button type="button" className="mobile-ghost" disabled={syncing || !cards.length} onClick={() => purge(cards)}>全部清空</button>
            : <button type="button" className="mobile-primary" disabled={syncing} onClick={create}>新建</button>}
        </div>
        {error && <p role="alert">{error}</p>}
        {!cards.length && <p className="mobile-empty">{trash ? "回收站是空的" : `还没有${kind === "notes" ? "笔记" : "便签"}`}</p>}
        {cards.map((card) => <article key={card.id} className="mobile-card">
          {trash ? <div>
            <span><strong>{cardTitle(card)}</strong> <span className="mobile-kind">{card.kind === "notes" ? "笔记" : "便签"}</span>
              <span className="mobile-card-side"> {dayLabel(card.deletedAt ?? card.updatedAt)}</span><br />
              <CardMeta card={card} /> <span>还剩 {Math.max(0, Math.ceil(((card.deletedAt ?? Date.now()) + 30 * 86400000 - Date.now()) / 86400000))} 天</span></span>
            <span className="mobile-trash-actions">
              <button type="button" disabled={syncing} onClick={() => save({ ...card, deletedAt: undefined })}>恢复</button>
              <button type="button" disabled={syncing} onClick={() => purge([card])}>彻底删除</button>
            </span></div> :
            <button type="button" disabled={syncing} onClick={() => edit(card)}>
              <span className="mobile-card-head"><strong>{cardTitle(card)}</strong>
                <span className="mobile-card-side">{card.favorite ? "★" : "☆"} {dayLabel(card.updatedAt)} ⌄</span></span>
              <CardMeta card={card} />
              <span className="mobile-card-preview">{previewText(card)}</span>
            </button>}
        </article>)}
      </section>
    </>}
  </main>;
}
