import { lazy, Suspense, useRef, useState, type PointerEvent } from "react";
import { FigIcon, NavIcon } from "./App";
import { cardTitle, type CardKind, type LocalCard } from "./cardStore";
import { CardLines, noteText } from "./LocalCards";
import { hasImagePlaceholders, openMobileLibrary, signOutMobile, syncMobileLibrary, type LibraryBinding } from "./mobileLibrary";
import { isDeletion, localEntries, syncCards, type Entries } from "./nutstoreSync";
import { useMobileLibrarySync } from "./useMobileLibrarySync";
import { BrandLogo } from "./BrandLogo";
import { MobileAuthForm } from "./MobileAuthForm";
import "./styles/mobile-library.css";

const Editor = lazy(() => import("./NoteBody"));
const sessionKey = "shimmer.mobile-test-session";
type Session = { code: string; id: string };
type CachedLibrary = { cards: LocalCard[]; base: LibraryBinding["base"]; deletions?: Record<string, number> };
const empty = (): CachedLibrary => ({ cards: [], base: {} });
const trashLifetime = 30 * 86400000;
const swipeWidth = 76;

function cachedLibrary(entries: Entries<LocalCard>, base: LibraryBinding["base"]): CachedLibrary {
  const deletions = Object.fromEntries(Object.entries(entries).flatMap(([id, card]) =>
    card && isDeletion(card) ? [[id, card.removedAt]] : []));
  return { cards: syncCards(entries, []), base, deletions };
}

function isInTrash(card: LocalCard) {
  return !!card.deletedAt && Date.now() - card.deletedAt < trashLifetime;
}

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

function SwipeCard({ card, disabled, revealed, setRevealed, edit, remove }: {
  card: LocalCard; disabled: boolean; revealed: boolean; setRevealed: (value: boolean) => void;
  edit: () => void; remove: () => void;
}) {
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState<number>();
  const finish = (event: PointerEvent<HTMLButtonElement>, canceled = false) => {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    if (!start.dragging) return;
    setOffset(undefined);
    if (!canceled) {
      suppressClick.current = true;
      setRevealed((revealed ? -swipeWidth : 0) + event.clientX - start.x < -swipeWidth / 2);
    }
  };

  return <article className="mobile-card mobile-swipe-card">
    <button type="button" className={`mobile-card-face${offset !== undefined ? " is-dragging" : ""}`}
      disabled={disabled} style={{ transform: `translateX(${offset ?? (revealed ? -swipeWidth : 0)}px)` }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
      }}
      onPointerMove={(event) => {
        const start = gesture.current;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.dragging) {
          if (Math.abs(dy) >= 7 && Math.abs(dy) > Math.abs(dx)) { gesture.current = null; return; }
          if (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy) || (!revealed && dx > 0)) return;
          start.dragging = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        setOffset(Math.max(-swipeWidth, Math.min(0, (revealed ? -swipeWidth : 0) + dx)));
      }}
      onPointerUp={finish} onPointerCancel={(event) => finish(event, true)}
      onLostPointerCapture={(event) => {
        if (event.target === event.currentTarget) finish(event, true);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "Escape") {
          event.preventDefault();
          setRevealed(event.key === "ArrowLeft");
        }
      }}
      onClick={(event) => {
        if (event.detail && suppressClick.current) { suppressClick.current = false; return; }
        if (revealed) setRevealed(false);
        else edit();
      }}>
      <span className="mobile-card-head"><strong>{cardTitle(card)}</strong>
        <span className="mobile-card-side">{card.favorite ? "★" : "☆"} {dayLabel(card.updatedAt)} ⌄</span></span>
      <CardMeta card={card} />
      <span className="mobile-card-preview">{previewText(card)}</span>
    </button>
    <button type="button" className="mobile-swipe-delete" disabled={disabled || !revealed}
      aria-hidden={!revealed} aria-label={`移入回收站：${cardTitle(card)}`} onClick={remove}>
      <FigIcon name="secondary-recycle" />
    </button>
  </article>;
}

export default function MobileLibraryPage() {
  const [session, setSession] = useState(() => restore<Session | null>(sessionKey, null));
  const [library, setLibrary] = useState(() => session ? restore(`shimmer.mobile-library:${session.id}`, empty()) : empty());
  const current = useRef(library);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<CardKind>("memos");
  const [trash, setTrash] = useState(false);
  const [trashIds, setTrashIds] = useState<string[] | null>(null);
  const [revealedId, setRevealedId] = useState<string>();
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
      const { cards, base, deletions } = current.current;
      return { entries: localEntries(cards, {}, [], deletions), base };
    }, async ({ entries }, binding) => {
      store(session.id, cachedLibrary(entries, binding.base));
      setTrashIds(null);
      setRevealedId(undefined);
    });
    return true;
  });

  const authenticated = async (value: string) => {
    const remote = await openMobileLibrary(value);
    const cached = restore(`shimmer.mobile-library:${remote.id}`, empty());
    await syncMobileLibrary(value, remote.id, () => ({
      entries: localEntries(cached.cards, {}, [], cached.deletions),
      base: cached.base,
    }), async ({ entries }, binding) => store(remote.id, cachedLibrary(entries, binding.base)), remote);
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
      setTrash(false);
      setTrashIds(null);
      setRevealedId(undefined);
    } catch { setError("退出失败，请重试。"); }
  };

  const cards = library.cards.filter((card) => trash
    ? isInTrash(card)
    : card.kind === kind && !card.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const imageNote = !!draft && hasImagePlaceholders(draft.body);
  const show = (tab: CardKind | "trash") => {
    setTrash(tab === "trash");
    if (tab !== "trash") setKind(tab);
    setTrashIds(null);
    setRevealedId(undefined);
  };
  const selectedCards = trashIds ? cards.filter((card) => trashIds.includes(card.id)) : [];
  const allSelected = cards.length > 0 && selectedCards.length === cards.length;
  const remove = (card: LocalCard) => {
    setRevealedId(undefined);
    save({ ...card, deletedAt: Date.now(), pinned: false });
  };
  const updateTrash = (permanent: boolean) => {
    const selected = new Set(trashIds);
    const snapshot = current.current;
    const cardsToChange = snapshot.cards.filter((card) => selected.has(card.id) && isInTrash(card));
    if (!cardsToChange.length) return;
    if (permanent && !window.confirm(`将永久删除选中的 ${cardsToChange.length} 条记录。此操作无法撤销。`)) return;
    const targets = new Set(cardsToChange.map(({ id }) => id));
    const now = Date.now();
    try {
      const cards = permanent ? snapshot.cards.filter((card) => !targets.has(card.id))
        : snapshot.cards.map((card) => targets.has(card.id)
          ? { ...card, deletedAt: undefined, updatedAt: Math.max(now, card.updatedAt + 1) } : card);
      const deletions = permanent ? { ...snapshot.deletions, ...Object.fromEntries(cardsToChange.map((card) =>
        [card.id, Math.max(now, card.updatedAt + 1)])) } : snapshot.deletions;
      store(session.id, { ...snapshot, cards, deletions });
      setError("");
      setTrashIds(null);
    } catch { setError("手机存储不足，请重试。"); }
  };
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
          <button type="button" className="mobile-trash" onClick={() => remove(draft)}>移入回收站</button>}
        <button type="button" className="mobile-primary" onClick={() => save(draft)}>保存</button>
      </div>
    </section> : <>
      <nav aria-label="内容" className="mobile-tabs">
        <button type="button" aria-label="便签" aria-pressed={!trash && kind === "memos"} onClick={() => show("memos")}><NavIcon tab="memos" /></button>
        <button type="button" aria-label="笔记" aria-pressed={!trash && kind === "notes"} onClick={() => show("notes")}><NavIcon tab="notes" /></button>
        <button type="button" aria-label="回收站" aria-pressed={trash} onClick={() => show("trash")}><FigIcon name="secondary-recycle" /></button>
      </nav>
      <section className="mobile-list">
        <div className="mobile-list-heading">
          <h1>{trash ? "回收站" : kind === "notes" ? "笔记" : "便签"}</h1>
          {trash
            ? <div className="mobile-trash-tools">
              {trashIds && <>
                <button type="button" disabled={syncing || !cards.length}
                  onClick={() => setTrashIds(allSelected ? [] : cards.map(({ id }) => id))}>{allSelected ? "取消全选" : "全选"}</button>
                <button type="button" className="mobile-icon-button" aria-label="退出多选" onClick={() => setTrashIds(null)}>×</button>
              </>}
              <button type="button" className={`mobile-icon-button${trashIds ? " mobile-trash" : ""}`}
                aria-label={trashIds ? "删除所选" : "多选删除"} aria-pressed={!!trashIds}
                disabled={syncing || (trashIds ? !selectedCards.length : !cards.length)}
                onClick={() => trashIds ? updateTrash(true) : setTrashIds([])}><FigIcon name="secondary-recycle" /></button>
              {trashIds && <button type="button" className="mobile-icon-button" aria-label="恢复所选"
                disabled={syncing || !selectedCards.length} onClick={() => updateTrash(false)}><FigIcon name="export" /></button>}
            </div>
            : <button type="button" className="mobile-primary mobile-icon-button" aria-label={kind === "notes" ? "新建笔记" : "新建便签"}
              disabled={syncing} onClick={create}><FigIcon name="secondary-add" /></button>}
        </div>
        {error && <p role="alert">{error}</p>}
        {!cards.length && <p className="mobile-empty">{trash ? "回收站是空的" : `还没有${kind === "notes" ? "笔记" : "便签"}`}</p>}
        {cards.map((card) => trash ? <article key={card.id} className="mobile-card">
          <label className="mobile-trash-row">
            {trashIds && <input type="checkbox" aria-label={`选择 ${cardTitle(card)}`} disabled={syncing}
              checked={trashIds.includes(card.id)} onChange={(event) => setTrashIds(event.target.checked
                ? [...trashIds, card.id] : trashIds.filter((id) => id !== card.id))} />}
            <span className="mobile-trash-info">
              <span className="mobile-card-head"><strong>{cardTitle(card)}</strong>
                <span className="mobile-card-side">{dayLabel(card.deletedAt ?? card.updatedAt)}</span></span>
              <span className="mobile-kind">{card.kind === "notes" ? "笔记" : "便签"}</span>
              <CardMeta card={card} />
              <span className="mobile-trash-days">还剩 {Math.max(0, Math.ceil(((card.deletedAt ?? Date.now()) + trashLifetime - Date.now()) / 86400000))} 天</span>
            </span>
          </label>
        </article> : <SwipeCard key={card.id} card={card} disabled={syncing} revealed={revealedId === card.id}
          setRevealed={(value) => setRevealedId(value ? card.id : undefined)} edit={() => edit(card)} remove={() => remove(card)} />)}
      </section>
    </>}
  </main>;
}
