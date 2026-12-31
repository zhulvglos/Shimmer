import { matchesShortcut, remapTextHistory, shortcutFor } from "./shortcuts";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { save as chooseSaveFile } from "@tauri-apps/plugin-dialog";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ReminderCalendar } from "./ReminderCalendar";
import { Chevron, FigIcon, type OnlineEngine } from "./App";
import { modelRequest } from "./recordings";
import { cardTitle, type CardKind, type LocalCard, type MemoLine } from "./cardStore";

const NoteBody = lazy(() => import("./NoteBody"));

type NoteDraft = { scope: string; card: LocalCard; isNew: boolean; isStored: boolean };
const noteDrafts = new Map<string, NoteDraft>();
export const hasUnsavedNotes = () => noteDrafts.size > 0;
export const unsavedNotes = (scope: string) => Array.from(noteDrafts.values()).filter((draft) => draft.scope === scope);

type SaveCard = (card: LocalCard) => boolean;
const cardDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });

export function CardPinIcon({ floating = false, selected = false }: { floating?: boolean; selected?: boolean }) {
  return <svg viewBox="0 0 24 24" fill={selected ? "color-mix(in srgb, currentColor 34%, transparent)" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
    {floating ? <path d="M6 4h12v16l-6-4-6 4V4Z" /> : <path d="M5 4h14v10l-6 6H5V4Zm8 16v-6h6" />}
  </svg>;
}

export function CardLines({ lines, update, readOnly = false, desktopShortcuts = false }: { lines: MemoLine[]; update?: (lines: MemoLine[]) => void; readOnly?: boolean; desktopShortcuts?: boolean }) {
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);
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
    update?.(next);
  };
  return <div className="innercard checkwrap"><div className="checklist" aria-label="便签清单">
    {lines.map((line, index) => <div className={`ckrow${line.done ? " done" : ""}`} key={index}>
      <input type="checkbox" disabled={readOnly} checked={line.done} aria-label="打勾" onChange={(e) => update?.(lines.map((row, i) => i === index ? { ...row, done: e.target.checked } : row))} />
      <textarea className="cktxt" rows={1} readOnly={readOnly} aria-label={`清单第 ${index + 1} 行`} value={line.text} ref={(el) => { refs.current[index] = el; }}
        onChange={(e) => update?.(lines.map((row, i) => i === index ? { ...row, text: e.target.value } : row))}
        onKeyDown={(e) => { if (!readOnly && !e.nativeEvent.isComposing && (desktopShortcuts ? matchesShortcut(e, "newline") : e.key === "Enter")) { e.preventDefault(); add(index + 1); } }} />
      {!readOnly && <button type="button" className="ckdel" aria-label="删掉这行" onClick={() => update?.(lines.filter((_, i) => i !== index))}>✕</button>}
    </div>)}
    {!readOnly && <button type="button" className="ckadd" aria-label="加一行" onClick={() => add(lines.length)}>+</button>}
  </div></div>;
}

const modifiedDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const day = 86400000;

export function noteText(html: string) {
  const document = new DOMParser().parseFromString(html, "text/html");
  for (const node of document.body.querySelectorAll("br,p,h1,h2,h3,h4,h5,h6,li")) node.append("\n");
  return document.body.textContent.trim();
}

export async function exportCards(cards: LocalCard[], noun: string, format: "md" | "txt") {
  const content = cards.map((card) => {
    const lines = card.lines.filter((line) => line.text.trim()).map((line) =>
      format === "md" ? `- [${line.done ? "x" : " "}] ${line.text}` : `${line.done ? "☑" : "☐"} ${line.text}`);
    return [format === "md" ? `## ${cardTitle(card)}` : cardTitle(card), ...(card.kind === "notes" ? [noteText(card.body)] : lines), ...(card.tags.length ? [`标签：${card.tags.join("、")}`] : [])].join("\n");
  }).join("\n\n");
  if (isTauri()) {
    const path = await chooseSaveFile({ title: `导出${noun}`, defaultPath: `闪念-${noun}.${format}`,
      filters: [{ name: format === "md" ? "Markdown" : "纯文本", extensions: [format] }] });
    if (!path) return false;
    await invoke("write_content_export", { path, content });
    return true;
  }
  const url = URL.createObjectURL(new Blob([content], { type: format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `闪念-${noun}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

function CardExportDialog({ cards, noun, close }: { cards: LocalCard[]; noun: string; close: () => void }) {
  const [format, setFormat] = useState<"md" | "txt">("md");
  const [ids, setIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const download = async (selected: LocalCard[]) => {
    setSaving(true);
    setError("");
    try { if (await exportCards(selected, noun, format)) close(); }
    catch { setError("写入失败，请检查所选位置的权限后重试。"); }
    finally { setSaving(false); }
  };
  return <div className="modal-overlay" onClick={close} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
    <div className="modal-box card-export-dialog" role="dialog" aria-modal="true" aria-label="选择要导出的条目" onClick={(event) => event.stopPropagation()}>
      <div className="card-export-head"><b>导出{noun}</b><button autoFocus type="button" aria-label="关闭" onClick={close}>×</button></div>
      <div className="card-export-format">
        <label>导出格式 <select aria-label="导出格式" value={format} onChange={(event) => setFormat(event.target.value === "txt" ? "txt" : "md")}>
          <option value="md">Markdown</option><option value="txt">纯文本</option>
        </select></label>
        <span>已选 {ids.length} / {cards.length}</span>
      </div>
      <div className="card-export-list">
        {cards.map((card) => <label key={card.id}>
          <input type="checkbox" checked={ids.includes(card.id)} onChange={(event) => {
            setIds(event.target.checked ? [...ids, card.id] : ids.filter((id) => id !== card.id));
          }} />
          <span>{cardTitle(card)}</span><time>{cardDate.format(card.createdAt ?? card.updatedAt)}</time>
        </label>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="btn-ghost" disabled={saving || !ids.length} onClick={() => download(cards.filter((card) => ids.includes(card.id)))}>导出选中</button>
        <button type="button" className="btn-primary" disabled={saving} onClick={() => download(cards)}>导出全部</button>
      </div>
    </div>
  </div>;
}

function CardRow({ scope, card, kind, open, onToggle, save, pin, unpin, float, floats, pinnedIds, remove, restore, setTag, trashSelection, fresh = false, aiEngine, existingTags }: {
  scope: string; card?: LocalCard; kind: CardKind; open: boolean; onToggle: () => void; save: SaveCard;
  pin: (id: string) => void; unpin: (id: string) => void; float: (id: string) => void;
  floats: string[]; pinnedIds: Set<string>; remove?: () => void; restore?: () => void; setTag: (tag: string) => void; fresh?: boolean;
  trashSelection?: { checked: boolean; toggle: () => void };
  aiEngine?: OnlineEngine; existingTags?: string[];
}) {
  const draftKey = JSON.stringify([scope, card?.id ?? "new"]);
  const [draft, setDraft] = useState<LocalCard>(() => noteDrafts.get(draftKey)?.card ?? card ?? {
    id: crypto.randomUUID(), kind, title: "", body: "", tags: [], lines: [{ text: "", done: false }],
    updatedAt: Date.now(), createdAt: Date.now(),
  });
  const working = useRef(draft);
  const [result, setResult] = useState<"saved" | "error" | "dirty" | undefined>(() => noteDrafts.has(draftKey) ? "dirty" : undefined);
  const stored = useRef(!!card || noteDrafts.get(draftKey)?.isStored === true);
  const [reveal, setReveal] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  const [tagState, setTagState] = useState<"idle" | "loading" | "error">("idle");
  const [tagError, setTagError] = useState("");
  const lastSuggestKey = useRef("");
  const suggestTags = (saved: LocalCard) => {
    const body = noteText(saved.body).trim();
    if (!saved.title.trim() && body.length < 10) { setTagState("error"); setTagError("内容太少，先写一点再推荐"); return; }
    const key = `${saved.title}\n${body}`;
    if (!aiEngine?.apiUrl.trim() || !aiEngine.modelId.trim() || !isTauri()) {
      setTagState("error"); setTagError("还没配置 AI 引擎，去设置里填好再推荐"); return;
    }
    setTagState("loading"); setTagError("");
    void invoke<string[]>("suggest_tags", {
      config: modelRequest(aiEngine), title: saved.title, noteBody: body.slice(0, 4000),
      existingTags: existingTags ?? [], currentTags: [...saved.tags, ...tagSuggestions],
    }).then((tags) => {
      lastSuggestKey.current = key;
      setTagSuggestions(tags.filter((tag) => !working.current.tags.includes(tag)).slice(0, 5));
      setTagState("idle");
    }).catch((error) => { setTagState("error"); setTagError(`推荐失败：${String(error)}`); });
  };
  const start = useRef<{ x: number; y: number; id: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const trashed = !!card?.deletedAt;
  const memo = kind === "memos";
  const row = (open || (!memo && result === "dirty")) ? draft : card ?? draft;
  const completed = row.lines.filter((line) => line.done && line.text.trim()).length;
  const total = row.lines.filter((line) => line.text.trim()).length;
  const words = Array.from(noteText(row.body).replace(/\s/g, "")).length;
  const favorite = !!card?.favorite;
  const pinned = pinnedIds.has(row.id);
  const floating = floats.includes(row.id);
  useEffect(() => {
    if (card && !noteDrafts.has(draftKey) && working.current !== card) { working.current = card; setDraft(card); }
  }, [card, draftKey]);

  const write = (changes: Partial<LocalCard> = {}, edit = true) => {
    const current = working.current;
    const next = { ...current, ...changes, updatedAt: edit ? Date.now() : current.updatedAt };
    working.current = next;
    setDraft(next);
    const emptyNewCard = !stored.current && !next.title.trim() && !next.body && !next.reminderAt &&
      !next.lines.some((line) => line.text.trim());
    if (!memo && edit) {
      if (emptyNewCard) noteDrafts.delete(draftKey);
      else noteDrafts.set(draftKey, { scope, card: next, isNew: !card, isStored: stored.current });
      setResult(emptyNewCard ? undefined : "dirty");
      return true;
    }
    if (emptyNewCard) return false;
    const success = save({ ...next, favorite: card?.favorite ?? next.favorite });
    if (success) noteDrafts.delete(draftKey);
    stored.current ||= success;
    setResult(success ? "saved" : "error");
    return success;
  };
  const saveNote = () => {
    const firstSave = !stored.current;
    if (write({}, false) && firstSave && !working.current.tags.length) suggestTags(working.current);
  };
  const ready = () => (stored.current && result !== "error") || (memo && write({}, false));
  const toggle = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (reveal) { setReveal(false); return; }
    if (!memo || result !== "error" || write({}, false)) onToggle();
  };
  const finishSwipe = (event: React.PointerEvent<HTMLElement>, canceled = false) => {
    const gesture = start.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    start.current = null;
    if (!gesture.dragging) return;
    const distance = (reveal ? -76 : 0) + event.clientX - gesture.x;
    event.currentTarget.classList.remove("is-swiping");
    event.currentTarget.style.removeProperty("--swipe-offset");
    if (!canceled) {
      suppressClick.current = true;
      setReveal(distance < -38);
    }
  };
  const hasMeta = !memo || !fresh || total > 0 || row.reminderAt || trashed;
  return <div className="card-swipe">
    {remove && !open && <button type="button" tabIndex={reveal ? 0 : -1} aria-hidden={!reveal} className="card-swipe-delete" onClick={() => { setReveal(false); remove(); }}>
      <FigIcon name="secondary-recycle" />删除
    </button>}
    <article data-card-id={row.id} className={`tcard local-card-editor stable-card${open ? " open" : ""}${reveal && !open ? " revealing" : ""}`}
      onPointerDown={(event) => {
        suppressClick.current = false;
        if (!open && remove && event.button === 0 && event.isPrimary) {
          start.current = { x: event.clientX, y: event.clientY, id: event.pointerId, dragging: false };
        }
      }} onPointerMove={(event) => {
        const gesture = start.current;
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.dragging) {
          if (Math.abs(dy) >= 7 && Math.abs(dy) > Math.abs(dx)) { start.current = null; return; }
          if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy) || (!reveal && dx > 0)) return;
          gesture.dragging = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.classList.add("is-swiping");
        }
        const offset = Math.max(-76, Math.min(0, (reveal ? -76 : 0) + dx));
        event.currentTarget.style.setProperty("--swipe-offset", `${offset}px`);
      }} onPointerUp={finishSwipe} onPointerCancel={(event) => finishSwipe(event, true)}
      onLostPointerCapture={(event) => finishSwipe(event, true)}
      onClickCapture={(event) => {
        if (event.detail > 0 && suppressClick.current) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={(event) => {
        if (!open || trashed || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (!memo && matchesShortcut(event, "save-note")) {
          event.preventDefault();
          saveNote();
        } else remapTextHistory(event);
      }}>
      <div className="tcard-head stable-card-head">
        {trashSelection && <input type="checkbox" className="trash-select" checked={trashSelection.checked}
          aria-label={`选中 ${cardTitle(row)}`} onChange={trashSelection.toggle} />}
        <input className="tcard-title local-card-title" aria-label={open && !trashed ? (memo ? "便签标题" : "笔记标题") : cardTitle(row)}
          readOnly={!open || trashed} placeholder={fresh && memo ? "写个主题，比如「下午买菜」" : cardTitle(row)}
          value={open && !trashed ? row.title : cardTitle(row)}
          onFocus={(event) => { if (open && !trashed && !row.title) event.currentTarget.select(); }}
          onClick={() => { if (!open) (trashSelection?.toggle ?? toggle)(); }}
          onKeyDown={(event) => { if (!open && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); (trashSelection?.toggle ?? toggle)(); } }}
          onChange={(event) => write({ title: event.target.value })} />
        {!memo && !trashed && !fresh && <button type="button" className={`collapse-btn card-star${favorite ? " starred" : ""}`}
          aria-pressed={favorite}
          aria-label={favorite ? "取消收藏" : "收藏笔记"} onClick={() => card && save({ ...card, favorite: !favorite })}>
          <FigIcon name="secondary-star-outline" />
        </button>}
        {fresh && memo ? <button type="button" className={`card-bell${row.reminderAt ? " on" : ""}`} aria-label="设置提醒" aria-expanded={reminderOpen}
          onClick={() => setReminderOpen((value) => !value)}><FigIcon name="bell-unset" /></button> :
          <time className="tcard-date">{fresh ? "新笔记" : cardDate.format(row.createdAt ?? row.updatedAt)}</time>}
        <button type="button" className="collapse-btn" aria-label={open ? "收起卡片" : `展开 ${cardTitle(row)}`} aria-expanded={open}
          onClick={trashSelection?.toggle ?? toggle}>
          <Chevron dir={open ? "up" : "down"} />
        </button>
      </div>
      {hasMeta && <div className="local-card-meta stable-card-meta">
        {memo ? <>
          {total > 0 && <span className="memo-progress"><svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M2 2h10v10H2zM4 7l2 2 4-5" />
          </svg>{completed}/{total}</span>}
          {row.reminderAt && <span className="memo-progress">{modifiedDate.format(row.reminderAt)}</span>}
          {!fresh && (row.reminderAt || !trashed) && <button type="button" className={`card-bell${row.reminderAt ? " on" : ""}`} aria-label="设置提醒" disabled={trashed} onClick={() => { if (!open) onToggle(); setReminderOpen((value) => !value); }}><FigIcon name="bell-unset" /></button>}
        </> : <>
          {row.tags.map((tag) => <button type="button" className="tag" key={tag} disabled={trashed} onClick={() => setTag(tag)}>{tag}</button>)}
          <span>约 {words} 字</span>
        </>}
        {trashed && <span className="trash-countdown">{Math.ceil((card!.deletedAt! + 30 * day - Date.now()) / day) > 0
          ? `还剩 ${Math.ceil((card!.deletedAt! + 30 * day - Date.now()) / day)} 天` : "已满 30 天"}</span>}
        {!trashed && !fresh && <div className="local-card-actions">
          <button type="button" className="collapse-btn" aria-label={pinned ? "取消贴边" : "贴边"} title={pinned ? "取消贴边" : "贴边"} aria-pressed={pinned} onClick={() => { if (ready()) (pinned ? unpin : pin)(row.id); }}><CardPinIcon selected={pinned} /></button>
          <button type="button" className="collapse-btn" aria-label={floating ? "收回浮贴" : "置顶浮贴"} title={floating ? "收回浮贴" : "置顶浮贴"} aria-pressed={floating} onClick={() => { if (ready()) float(row.id); }}><CardPinIcon floating selected={floating} /></button>
        </div>}
      </div>}
      {open && <div className="tcard-detail">
        {memo && fresh && <div className="edmeta">新建便签 · 写完自动保存</div>}
        {memo && row.meetingSource && <details className="meeting-source">
          <summary>来自录音 · {String(row.meetingSource.recordingName || "会议")}</summary>
          <div>负责人 · {String(row.meetingSource.owner || "未指定")}</div>
          {typeof row.meetingSource.dueAt === "number" && <div>原定时间 · {new Date(row.meetingSource.dueAt).toLocaleString()}</div>}
          {typeof row.meetingSource.evidence === "string" && row.meetingSource.evidence}
        </details>}
        {reminderOpen && !trashed && <ReminderCalendar timestamp={row.reminderAt} close={() => setReminderOpen(false)}
          save={(timestamp) => { if (write({ reminderAt: timestamp })) setReminderOpen(false); }} />}
        {memo ? <CardLines desktopShortcuts lines={row.lines} update={(lines) => write({ lines })} readOnly={trashed} /> : trashed ?
          <div className="innercard docarea trashed-note">{noteText(row.body)}</div> : <>
          <Suspense fallback={<p className="empty-card">正在打开笔记…</p>}><NoteBody desktopShortcuts onSave={saveNote} initial={row.body} update={(body) => write({ body })} /></Suspense>
          <div className="tagrow"><span className="lbl">标签：</span>{row.tags.length ? row.tags.map((tag) =>
            <button type="button" key={tag} className="tag" onClick={() => write({ tags: row.tags.filter((value) => value !== tag) })}>{tag}</button>) : <span className="hint">还没有标签</span>}
            <button type="button" className="aitag" disabled={tagState === "loading"}
              onClick={() => suggestTags(working.current)}>{tagState === "loading" ? "正在推荐…" : "✦ AI 推荐标签"}</button></div>
          {tagState === "error" && <div className="tagrow"><span className="hint">{tagError}</span></div>}
          {tagSuggestions.length > 0 && <div className="tagrow"><span className="lbl">AI 推荐：</span>
            {tagSuggestions.filter((tag) => !row.tags.includes(tag)).map((tag) =>
              <button type="button" className="aitag" key={tag}
                onClick={() => { write({ tags: [...row.tags, tag] }); setTagSuggestions((items) => items.filter((item) => item !== tag)); }}>+ {tag}</button>)}
          </div>}
        </>}
        <div className="card-detail-footer">
        {trashed ? <button type="button" className="btn-ghost card-restore" onClick={restore}>恢复</button> : result &&
          <div className="card-save-status" role="status">{result === "error" ? "保存失败，请重试" : result === "dirty" ? `未保存 · ${shortcutFor("save-note")} 保存` : "✓ 已保存"}</div>}
        {!fresh && <time className="card-modified">上次修改 {modifiedDate.format(row.updatedAt)}</time>}
        </div>
      </div>}
    </article>
  </div>;
}

const normalizeTag = (value: string) => value.normalize("NFKC").replace(/[\u3000\s]+/g, " ").trim().toLowerCase();

export function CardsPane({ scope, kind, sub, newCardRequest = 0, cards, failed, selected, select, close, save, togglePin, toggleFloat, floats, clearTrash, aiEngine }: {
  scope: string; kind: CardKind; sub: string; newCardRequest?: number; cards: LocalCard[]; failed: boolean; selected: string | null; select: (id: string) => void; close: () => void;
  save: SaveCard; togglePin: (id: string) => void; toggleFloat: (id: string) => void; floats: string[]; clearTrash: (ids: string[]) => boolean;
  aiEngine?: OnlineEngine;
}) {
  const [tag, setTag] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [trashIds, setTrashIds] = useState<string[] | null>(null);
  useEffect(() => { setTag(null); setConfirmClear(false); setExportOpen(false); setTrashIds(null); }, [kind, sub]);
  const list = cards.filter((card) => {
    if (card.kind !== kind) return false;
    if (sub === "recycle") return !!card.deletedAt;
    if (card.deletedAt) return false;
    if (selected === card.id) return true;
    if (tag && !card.tags.some((value) => normalizeTag(value) === normalizeTag(tag))) return false;
    if (sub === "fav") return card.favorite;
    if (sub === "todo") return card.lines.some((line) => line.text.trim() && !line.done);
    if (sub === "done") return card.lines.some((line) => line.text.trim()) && card.lines.every((line) => !line.text.trim() || line.done);
    return true;
  }).sort((a, b) => (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt) || a.id.localeCompare(b.id));
  const allSelected = !!list.length && list.every((card) => trashIds?.includes(card.id));
  const noun = kind === "memos" ? "便签" : "笔记";
  const title = sub === "recycle" ? "回收站" : sub === "todo" ? "待办" : sub === "done" ? "已办" : sub === "fav" ? "收藏" : noun;
  const props = { scope, kind, save, pin: togglePin, unpin: togglePin, float: toggleFloat, floats, aiEngine,
    existingTags: Array.from(new Set(cards.filter((card) => !card.deletedAt).flatMap((card) => card.tags))),
    pinnedIds: new Set(cards.filter((card) => card.pinned).map((card) => card.id)), setTag: (value: string) => { close(); setTag(value); } };
  if (failed) return <p role="alert" className="empty-card">本地记录暂时无法读取。</p>;
  if (sub === "new") return <><div className="count-bar">新建{noun}</div><CardRow key={`${kind}:${newCardRequest}`} {...props} open fresh onToggle={close} /></>;
  return <>
    <div className="count-bar">
      <span>{title} · {list.length} {kind === "memos" ? "条" : "篇"}</span>
      {tag && <button type="button" className="tag" onClick={() => setTag(null)}>{tag} ×</button>}
      <div className="card-count-actions">
        {trashIds && <>
          <button type="button" className="trash-select-all" onClick={() => setTrashIds(allSelected ? [] : list.map((card) => card.id))}>{allSelected ? "取消全选" : "全选"}</button>
          <button type="button" className="count-export" aria-label="退出多选" title="退出多选" onClick={() => setTrashIds(null)}>×</button>
        </>}
        {sub === "recycle" && <button type="button" className="count-export" aria-pressed={!!trashIds}
          aria-label={trashIds ? "删除所选" : "多选删除"} title={trashIds ? "删除所选" : "多选删除"}
          disabled={trashIds ? !trashIds.length : !list.length}
          onClick={() => { if (trashIds) setConfirmClear(true); else { close(); setTrashIds([]); } }}>
          <FigIcon name="secondary-recycle" />
        </button>}
        <button type="button" className="count-export" aria-label={`导出${noun}`} title={`导出${noun}`} disabled={!list.length} onClick={() => setExportOpen(true)}><FigIcon name="export" /></button>
      </div>
    </div>
    {list.length === 0 && <div className="empty-card">{sub === "recycle" ? "回收站是空的" : `这里还没有${noun}`}</div>}
    <div className="demo-memos">
      {list.map((card) => <CardRow key={card.id} {...props} card={card} open={!trashIds && selected === card.id}
        trashSelection={trashIds ? { checked: trashIds.includes(card.id), toggle: () =>
          setTrashIds(trashIds.includes(card.id) ? trashIds.filter((id) => id !== card.id) : [...trashIds, card.id]) } : undefined}
        onToggle={() => selected === card.id ? close() : select(card.id)}
        remove={card.deletedAt ? undefined : () => { if (save({ ...card, deletedAt: Date.now(), pinned: false })) close(); }}
        restore={card.deletedAt ? () => { if (save({ ...card, deletedAt: undefined })) close(); } : undefined} />)}
    </div>
    {exportOpen && <CardExportDialog cards={list} noun={noun} close={() => setExportOpen(false)} />}
    {confirmClear && trashIds && <div className="modal-overlay" onClick={() => setConfirmClear(false)}>
      <div className="modal-box account-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="confirm-title">永久删除？</div><p className="confirm-text">将永久删除选中的 {trashIds.length} {kind === "memos" ? "条便签" : "篇笔记"}，无法恢复。</p>
        <div className="modal-actions">
          <button className="btn-primary" type="button" onClick={() => { if (clearTrash(trashIds)) { setConfirmClear(false); setTrashIds(null); close(); } }}>确认删除</button>
          <button className="btn-ghost" type="button" onClick={() => setConfirmClear(false)}>取消</button>
        </div>
      </div>
    </div>}
  </>;
}
