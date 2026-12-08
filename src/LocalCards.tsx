import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Chevron, FigIcon } from "./App";
import { cardTitle, type CardKind, type LocalCard, type MemoLine } from "./cardStore";

const NoteBody = lazy(() => import("./NoteBody"));

type SaveCard = (card: LocalCard) => boolean;
const cardDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });

export function CardPinIcon({ floating = false }: { floating?: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
    {floating ? <path d="M6 4h12v16l-6-4-6 4V4Z" /> : <path d="M5 4h14v10l-6 6H5V4Zm8 16v-6h6" />}
  </svg>;
}

export function CardLines({ lines, update }: { lines: MemoLine[]; update: (lines: MemoLine[]) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const targetFocus = useRef<number | null>(null);
  useEffect(() => {
    if (targetFocus.current === null) return;
    refs.current[targetFocus.current]?.focus();
    targetFocus.current = null;
  }, [lines]);
  const add = (index: number) => {
    const next = [...lines];
    next.splice(index, 0, { text: "", done: false });
    targetFocus.current = index;
    update(next);
  };
  return <div className="innercard checkwrap"><div className="checklist" aria-label="便签清单">
    {lines.map((line, index) => <div className={`ckrow${line.done ? " done" : ""}`} key={index}>
      <input type="checkbox" checked={line.done} aria-label="打勾" onChange={(e) => update(lines.map((row, i) => i === index ? { ...row, done: e.target.checked } : row))} />
      <input className="cktxt" aria-label={`清单第 ${index + 1} 行`} value={line.text} ref={(el) => { refs.current[index] = el; }}
        onChange={(e) => update(lines.map((row, i) => i === index ? { ...row, text: e.target.value } : row))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(index + 1); } }} />
      <button type="button" className="ckdel" aria-label="删掉这行" onClick={() => update(lines.filter((_, i) => i !== index))}>✕</button>
    </div>)}
    <button type="button" className="ckadd" aria-label="加一行" onClick={() => add(lines.length)}>+</button>
  </div></div>;
}

function CardEditor({ card, kind, save, close, pin, float, pins, floats, remove }: {
  card?: LocalCard; kind: CardKind; save: SaveCard; close: () => void;
  pin: (id: string) => void; float: (id: string) => void; pins: Set<string>; floats: string[];
  remove?: () => void;
}) {
  const initial = () => card ?? { id: crypto.randomUUID(), kind, title: "", body: "", tags: [], lines: [{ text: "", done: false }], updatedAt: Date.now() };
  const [draft, setDraft] = useState<LocalCard>(initial);
  const [result, setResult] = useState<"saved" | "error">();
  const stored = useRef(!!card);
  const write = (changes: Partial<LocalCard> = {}) => {
    const next = { ...draft, ...changes, updatedAt: Date.now() };
    setDraft(next);
    if (!stored.current && !next.title.trim() && !next.body && !next.lines.some((line) => line.text.trim())) return false;
    const success = save(next);
    stored.current ||= success;
    setResult(success ? "saved" : "error");
    return success;
  };
  const memo = kind === "memos";
  const pinned = pins.has(draft.id);
  const floating = floats.includes(draft.id);
  return <article className="tcard open local-card-editor" onKeyDown={(e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); write(); }
  }}>
    <div className="tcard-head">
      <input className="tcard-title local-card-title" aria-label={memo ? "便签标题" : "笔记标题"} placeholder={memo ? "写个主题，比如「下午买菜」" : "无标题笔记"} value={draft.title} onChange={(e) => write({ title: e.target.value })} />
      <button type="button" className="collapse-btn" aria-label="收起卡片" onClick={() => { if (result !== "error" || write()) close(); }}><Chevron dir="up" /></button>
    </div>
    <div className="tcard-detail">
      {memo ? <CardLines lines={draft.lines} update={(lines) => write({ lines })} /> : <>
        <Suspense fallback={<p className="empty-card">正在打开笔记…</p>}><NoteBody initial={draft.body} update={(body) => write({ body })} /></Suspense>
        <div className="tagrow"><span className="lbl">标签</span>{draft.tags.map((tag) => <button type="button" key={tag} className="tag" onClick={() => write({ tags: draft.tags.filter((value) => value !== tag) })}>{tag} ×</button>)}
          {["产品", "备忘", "API", "生活", "计划", "同步"].filter((tag) => !draft.tags.includes(tag)).slice(0, 3).map((tag) =>
            <button type="button" className="aitag" key={tag} onClick={() => write({ tags: [...draft.tags, tag] })}>+ {tag}</button>)}
        </div>
      </>}
      <div className="local-card-actions">
        <span role="status">{result === "error" ? "保存失败，请重试" : result === "saved" ? "✓ 已保存" : card ? "" : "输入后自动保存"}</span>
        {remove && <button type="button" className="collapse-btn" aria-label="移到回收站" onClick={remove}><FigIcon name="secondary-recycle" /></button>}
        <button type="button" className="collapse-btn" title={pinned ? "取消贴边" : "贴边"} aria-label={pinned ? "取消贴边" : "贴边"} aria-pressed={pinned} onClick={() => { if (write()) pin(draft.id); }}><CardPinIcon /></button>
        <button type="button" className="collapse-btn" title={floating ? "收回浮贴" : "置顶浮贴"} aria-label={floating ? "收回浮贴" : "置顶浮贴"} aria-pressed={floating} onClick={() => { if (write()) float(draft.id); }}><CardPinIcon floating /></button>
      </div>
    </div>
  </article>;
}

export function CardsPane({ kind, sub, cards, failed, selected, select, close, save, togglePin, toggleFloat, floats }: {
  kind: CardKind; sub: string; cards: LocalCard[]; failed: boolean; selected: string | null; select: (id: string) => void; close: () => void;
  save: SaveCard; togglePin: (id: string) => void; toggleFloat: (id: string) => void; floats: string[];
}) {
  const list = cards.filter((card) => {
    if (card.kind !== kind) return false;
    if (sub === "recycle") return !!card.deletedAt;
    if (card.deletedAt) return false;
    if (sub === "fav") return card.favorite;
    if (sub === "todo") return card.lines.some((line) => line.text.trim() && !line.done);
    if (sub === "done") return card.lines.some((line) => line.text.trim()) && card.lines.every((line) => !line.text.trim() || line.done);
    return true;
  }).sort((a, b) => b.updatedAt - a.updatedAt);
  const noun = kind === "memos" ? "便签" : "笔记";
  const title = sub === "recycle" ? "回收站" : sub === "todo" ? "待办" : sub === "done" ? "已办" : sub === "fav" ? "收藏" : noun;
  const props = { kind, save, close, pin: togglePin, float: toggleFloat, floats, pins: new Set(cards.filter((card) => card.pinned).map((card) => card.id)) };
  if (failed) return <p role="alert" className="empty-card">本地记录暂时无法读取。</p>;
  if (sub === "new") {
    const current = cards.find((card) => card.id === selected);
    return <><div className="count-bar">新建{noun}</div><CardEditor key={current && selected ? selected : "new"} {...props} card={current} /></>;
  }
  return <>
    <div className="count-bar">{title} · {list.length} {kind === "memos" ? "条" : "篇"}</div>
    {list.length === 0 && <div className="empty-card">{sub === "recycle" ? "回收站是空的" : `这里还没有${noun}`}</div>}
    <div className="demo-memos">
      {list.map((card) => selected === card.id && !card.deletedAt ?
        <CardEditor key={card.id} {...props} card={card} remove={() => {
          if (save({ ...card, deletedAt: Date.now(), pinned: false })) close();
        }} /> :
        <article className="tcard" key={card.id}>
          <div className="tcard-head">
            <button className="local-card-open" type="button" onClick={() => card.deletedAt ? save({ ...card, deletedAt: undefined }) : select(card.id)}>
              <span className="tcard-title">{cardTitle(card)}</span>
              <span className="tcard-date">{card.deletedAt ? "恢复" : cardDate.format(card.updatedAt)}</span>
              {!card.deletedAt && <Chevron dir="down" />}
            </button>
          </div>
          {!card.deletedAt && (card.tags.length > 0 || card.pinned || floats.includes(card.id) || kind === "notes") &&
            <div className="local-card-meta">
              {card.tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}
              {card.pinned && <span>已贴边</span>}
              {floats.includes(card.id) && <span>浮贴中</span>}
              {kind === "notes" && <button type="button" className="collapse-btn" aria-label={card.favorite ? "取消收藏" : "收藏笔记"} onClick={() => save({ ...card, favorite: !card.favorite })}><FigIcon name="secondary-star-outline" /></button>}
            </div>}
        </article>)}
    </div>
  </>;
}
