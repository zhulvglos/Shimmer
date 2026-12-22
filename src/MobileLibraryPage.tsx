import { lazy, Suspense, useRef, useState, type FormEvent } from "react";
import { cardTitle, type CardKind, type LocalCard } from "./cardStore";
import { CardLines, noteText } from "./LocalCards";
import { cloudMobile, hasImagePlaceholders, openMobileLibrary, signInMobile, signOutMobile, signUpMobile, syncMobileLibrary, type LibraryBinding } from "./mobileLibrary";
import { syncCards, type Entries } from "./nutstoreSync";
import { useMobileLibrarySync } from "./useMobileLibrarySync";
import { BrandLogo } from "./BrandLogo";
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

export default function MobileLibraryPage() {
  const [session, setSession] = useState(() => restore<Session | null>(sessionKey, null));
  const [library, setLibrary] = useState(() => session ? restore(`shimmer.mobile-library:${session.id}`, empty()) : empty());
  const current = useRef(library);
  const [code, setCode] = useState("");
  const [registering, setRegistering] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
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

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    setConnecting(true);
    setError("");
    let signedIn = false;
    try {
      const value = await (registering ? signUpMobile(code, password) : signInMobile(code, password));
      signedIn = true;
      const remote = await openMobileLibrary(value);
      const cached = restore(`shimmer.mobile-library:${remote.id}`, empty());
      await syncMobileLibrary(value, remote.id, () => ({
        entries: Object.fromEntries(cached.cards.map((card) => [card.id, card])),
        base: cached.base,
      }), async ({ entries }, binding) => store(remote.id, { cards: syncCards(entries, []), base: binding.base }), remote);
      const next = { code: value, id: remote.id };
      localStorage.setItem(sessionKey, JSON.stringify(next));
      setSession(next);
      setCode("");
      setPassword("");
    } catch {
      if (!cloudMobile) setError("连接失败，请检查测试访问码和网络。");
      else if (signedIn) setError("账号已登录，但暂时无法读取云端笔记。");
      else setError("闪念账号登录失败，请核对邮箱和密码后重试。");
    } finally { setConnecting(false); }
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
    <form className="mobile-login-card" onSubmit={connect}>
      <h1>手机同步</h1>
      <label htmlFor="mobile-code">{cloudMobile ? "闪念账号邮箱" : "测试访问码"}</label>
      <input id="mobile-code" type={cloudMobile ? "email" : "password"} autoComplete={cloudMobile ? "username" : "off"} required value={code} onChange={(event) => setCode(event.target.value)} />
      {cloudMobile && <>
        <label htmlFor="mobile-password">闪念账号密码</label>
        <input id="mobile-password" type="password" autoComplete="current-password" required value={password}
          onChange={(event) => setPassword(event.target.value)} />
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="mobile-primary" disabled={connecting}>{connecting ? "正在连接…" : registering ? "注册并同步" : "登录并同步"}</button>
      {cloudMobile && <button type="button" className="mobile-ghost" disabled={connecting}
        onClick={() => { setRegistering(!registering); setError(""); }}>
        {registering ? "已有账号，去登录" : "没有账号，去注册"}
      </button>}
    </form>
  </main>;

  const logOut = async () => {
    try {
      await signOutMobile();
      localStorage.removeItem(sessionKey);
      setSession(null);
      setLibrary(empty());
    } catch { setError("退出失败，请重试。"); }
  };

  const cards = library.cards.filter((card) => card.kind === kind && !!card.deletedAt === trash)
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
      <h1>{draft.kind === "notes" ? "编辑笔记" : "编辑便签"}</h1>
      <label htmlFor="mobile-title">标题</label>
      <input id="mobile-title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      {draft.kind === "memos" ? <CardLines lines={draft.lines} update={(lines) => setDraft({ ...draft, lines })} /> :
        imageNote ? <>
          <p className="mobile-editor-hint">这篇笔记含图片，正文请在电脑上编辑。</p>
          <div className="mobile-readonly">{noteText(draft.body)}</div>
        </> : <Suspense fallback={<p>正在打开编辑器…</p>}>
          <Editor initial={draft.body} update={(body) => setDraft({ ...draft, body })} allowImages={false} />
        </Suspense>}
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
          <h1>{trash ? "回收站" : kind === "notes" ? "笔记" : "便签"}</h1>
          {!trash && <button type="button" className="mobile-primary" disabled={syncing} onClick={create}>新建</button>}
        </div>
        {error && <p role="alert">{error}</p>}
        {!cards.length && <p className="mobile-empty">{trash ? "回收站是空的" : `还没有${kind === "notes" ? "笔记" : "便签"}`}</p>}
        {cards.map((card) => <article key={card.id} className="mobile-card">
          {trash ? <div><strong>{cardTitle(card)}</strong>
            <button type="button" disabled={syncing} onClick={() => save({ ...card, deletedAt: undefined })}>恢复</button></div> :
            <button type="button" disabled={syncing} onClick={() => edit(card)}><strong>{cardTitle(card)}</strong>
              <span className="mobile-card-preview">{card.kind === "memos"
                ? card.lines.filter((line) => line.text.trim()).map((line) => `${line.done ? "☑" : "☐"} ${line.text}`).join("\n")
                : noteText(card.body)}</span>
              <span className="mobile-card-meta">{new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(card.updatedAt)}
                {card.tags.length ? ` · ${card.tags.map((tag) => `#${tag}`).join(" ")}` : ""}</span>
            </button>}
        </article>)}
      </section>
    </>}
  </main>;
}
