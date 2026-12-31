import { useEffect, useRef, useState, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { MeetingReview } from "./MeetingReview";
import { recordingLocalTime } from "./meetingTasks";
import { readRecordingAudio, recordingWav } from "./recordingAudio";
import { FigIcon, type OnlineEngine } from "./App";
import { audioError, modelRequest, recordingDuration, type SavedRecording, type useRecording } from "./recordings";

const recordingDate = new Intl.DateTimeFormat("zh-CN", {
  month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const speeds = [1, 1.25, 1.5, 2, 0.75];
const swipeWidth = 76;

function recordingTitle(item: SavedRecording) {
  return item.title || `录音 ${recordingDate.format(item.createdAt)}`;
}

function RecordingPlayback({ item, player, folder, onError }: {
  item: SavedRecording;
  player: { current: ((time?: number) => Promise<void>) | null };
  folder: string;
  onError: (message: string) => void;
}) {
  const media = useRef<HTMLAudioElement>(null);
  const source = useRef<Promise<string> | null>(null);
  const alive = useRef(false);
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [duration, setDuration] = useState(item.duration / 1000);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void source.current?.then(URL.revokeObjectURL).catch(() => {});
    };
  }, []);

  const play = async (seek?: number) => {
    const audio = media.current;
    if (!audio) return;
    if (seek === undefined && !audio.paused) { audio.pause(); return; }
    setLoading(true);
    onError("");
    try {
      if (!source.current) source.current = (async () => {
        const bytes = await readRecordingAudio(folder, item.id);
        if (item.duration < 10 * 60 * 1000) {
          try { return URL.createObjectURL(new Blob([await recordingWav(bytes)], { type: "audio/wav" })); }
          catch { /* Let the browser try the original WebM if normalization is unavailable. */ }
        }
        return URL.createObjectURL(new Blob([bytes], { type: "audio/webm" }));
      })();
      const url = await source.current;
      if (!alive.current) return;
      if (audio.src !== url) audio.src = url;
      audio.playbackRate = speed;
      if (seek !== undefined) { audio.currentTime = seek; setTime(seek); }
      await audio.play();
    } catch {
      void source.current?.then(URL.revokeObjectURL).catch(() => {});
      source.current = null;
      if (alive.current) onError("无法播放原录音，请检查音频文件后重试");
    } finally { if (alive.current) setLoading(false); }
  };
  useEffect(() => {
    player.current = play;
    return () => { player.current = null; };
  }, [speed, folder, item.id]);

  const seek = (value: number) => {
    setTime(value);
    if (media.current?.src) media.current.currentTime = value;
    else void play(value);
  };

  return <div className="recording-playback">
    <audio ref={media} aria-label="原录音播放器" preload="none"
      onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
      onDurationChange={(event) => {
        const value = event.currentTarget.duration;
        if (Number.isFinite(value) && value > 0) setDuration(value);
      }}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button type="button" className="recording-play" aria-label={playing ? "暂停播放" : "播放原录音"} disabled={loading}
      onClick={() => void play()}><svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor">
        {playing ? <><rect x="4.5" y="3.5" width="2.2" height="9" rx="0.75" /><rect x="9.3" y="3.5" width="2.2" height="9" rx="0.75" /></>
          : <path d="M5 3.5 12 8 5 12.5Z" />}
      </svg></button>
    <input type="range" className="recording-seek" aria-label="播放进度" min={0} max={duration || 1} step={0.1} value={Math.min(time, duration)}
      onChange={(event) => seek(Number(event.target.value))} />
    <span className="recording-clock">{recordingDuration(time * 1000)} / {recordingDuration(duration * 1000)}</span>
    <button type="button" className="recording-speed" aria-label={`播放倍速 ${speed} 倍`} onClick={() => {
      const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
      if (media.current) media.current.playbackRate = next;
      setSpeed(next);
    }}>{speed}×</button>
  </div>;
}

function RecordingCard({ item, open, toggle, folder, busy, progress, error, act, exportNote, exportSummary, asr, summary, onError, trashSelection }: {
  trashSelection?: { checked: boolean; disabled: boolean };
  item: SavedRecording; open: boolean; toggle: () => void; folder: string; busy: boolean; progress: string; error: string;
  act: (command: string, params?: Record<string, unknown>) => Promise<boolean>;
  exportNote: () => void; exportSummary: () => void; asr: OnlineEngine; summary: OnlineEngine; onError: (message: string) => void;
}) {
  const [showEngines, setShowEngines] = useState(false);
  const hasCaptions = Boolean(item.liveCaptions?.length);
  const hasWords = Boolean(item.transcript) || hasCaptions;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(recordingTitle(item));
  const [swiped, setSwiped] = useState(false);
  const [offset, setOffset] = useState<number | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppress = useRef(false);
  const player = useRef<((time?: number) => Promise<void>) | null>(null);
  const previousTitle = recordingTitle(item);

  useEffect(() => {
    if (open) { setOffset(null); setSwiped(false); }
    else { setShowEngines(false); setEditing(false); }
  }, [open]);

  const finish = (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    if (!start.dragging) return;
    setOffset(null);
    if (cancelled) return;
    suppress.current = true;
    setSwiped((swiped ? -swipeWidth : 0) + event.clientX - start.x < -35);
  };

  const rename = async () => {
    const next = title.trim();
    if (!next || next === previousTitle) { setEditing(false); return; }
    if (await act("rename_recording", { title: next })) setEditing(false);
  };

  const transcribe = (provider = asr.provider) =>
    void act("transcribe_recording", { provider, confirmAgain: hasWords });

  return <div className="card-swipe recording-swipe">
    {!item.deleted && !open && (swiped || (offset ?? 0) < 0) && <button type="button" className="card-swipe-delete" disabled={busy}
      tabIndex={swiped ? 0 : -1} aria-hidden={!swiped} aria-label={`删除录音 ${previousTitle}`}
      onClick={() => void act("move_recording_to_trash", { restore: false }).then((ok) => { if (ok) setSwiped(false); })}>
      <FigIcon name="secondary-recycle" />删除
    </button>}
    <article className={`tcard recording-entry${open ? " open" : ""}${offset !== null ? " dragging" : ""}`}
      style={!open ? { transform: `translateX(${offset ?? (swiped ? -swipeWidth : 0)}px)` } : undefined}
      onPointerDown={(event) => {
        suppress.current = false;
        if (!open && !item.deleted && event.button === 0 && event.isPrimary)
          gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
      }}
      onPointerMove={(event) => {
        const start = gesture.current;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        if (!start.dragging) {
          const dy = event.clientY - start.y;
          if (Math.abs(dy) > 7 && Math.abs(dy) > Math.abs(dx)) { gesture.current = null; return; }
          if (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(dy) || (!swiped && dx > 0)) return;
          start.dragging = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        setOffset(Math.max(-swipeWidth, Math.min(0, (swiped ? -swipeWidth : 0) + dx)));
      }}
      onPointerUp={(event) => finish(event, false)} onPointerCancel={(event) => finish(event, true)}
      onLostPointerCapture={(event) => finish(event, true)}>
      <header className="recording-entry-head" onClick={trashSelection && !trashSelection.disabled ? toggle : undefined}>
        {trashSelection && <input type="checkbox" className="trash-select" aria-label={`选中 ${previousTitle}`}
          checked={trashSelection.checked} disabled={trashSelection.disabled}
          onClick={(event) => event.stopPropagation()} onChange={toggle} />}
        <div className="recording-entry-heading">
          {open && !item.deleted && editing
            ? <input className="recording-title-input" aria-label="录音标题" autoFocus maxLength={120} value={title}
                onFocus={(event) => event.currentTarget.select()} onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEditing(false);
                  else if (event.key === "Enter" && !event.nativeEvent.isComposing) void rename();
                }}
                onBlur={() => { if (!busy) void rename(); }} />
            : <strong onDoubleClick={() => { if (open && !item.deleted) { setTitle(previousTitle); setEditing(true); } }}
                title={open && !item.deleted ? "双击修改标题" : undefined}>{previousTitle}</strong>}
          <small>{recordingDate.format(item.createdAt)} · 时长 {recordingDuration(item.duration)}</small>
        </div>
        <span className={`recording-badge${!hasWords && !item.transcribeFailed ? " muted" : ""}`}>
          {progress ? "转写中…" : hasWords ? "已转写" : item.transcribeFailed ? "转写失败" : "未转写"}
        </span>
        {!editing && !trashSelection && <button type="button" className={`recording-toggle${open ? " recording-toggle-open" : ""}`}
          aria-label={`${open ? "收起" : "展开"} ${previousTitle}`} aria-expanded={open}
          onClick={(event) => {
            if (suppress.current && event.detail > 0) { suppress.current = false; return; }
            if (swiped) { setSwiped(false); return; }
            toggle();
          }} />}
      </header>
      {open && <div className="recording-entry-detail">
        {item.deleted ? <button type="button" className="btn-ghost" disabled={busy} onClick={() => void act("move_recording_to_trash", { restore: true })}>恢复</button> : <>
          <RecordingPlayback item={item} player={player} folder={folder} onError={onError} />
          {hasWords ? <>
            <h3 className="recording-text-label">{item.transcript ? "转写文字" : "字幕文字"} <span>
              {item.transcript ? item.transcriptModel : "腾讯云实时字幕"}
            </span></h3>
            <div className="recording-transcript">
              {(item.transcript ? item.transcriptSegments : item.liveCaptions)?.length
                ? (item.transcript ? item.transcriptSegments : item.liveCaptions)?.map((line, index) =>
                  <p key={index}><button type="button" onClick={() => void player.current?.(line.startMs / 1000)}>{recordingDuration(line.startMs)}</button>
                    {"speaker" in line && line.speaker != null && <strong>说话人 {String(line.speaker)}：</strong>}{line.text}</p>)
                : <p className="recording-text">{item.transcript}</p>}
            </div>
            <div className="recording-actions">
              {!item.transcript && <button className="recording-primary" type="button" disabled={busy} onClick={() => transcribe()}>转写整段录音</button>}
              <button type="button" disabled={busy} aria-expanded={showEngines} onClick={() => setShowEngines((value) => !value)}>
                {showEngines ? "收起重转" : "重新转写"}
              </button>
              <button type="button" onClick={exportNote}>原文存为笔记</button>
              <button type="button" disabled={busy} onClick={() => void act("summarize_recording", { config: modelRequest(summary), referenceTime: item.recordedLocal || recordingLocalTime(item.createdAt) })}>
                {item.summary ? "重新生成纪要和待办" : "生成纪要和待办"}
              </button>
            </div>
          </> : <>
            <h3 className="recording-text-label">转写文字</h3>
            <div className="recording-transcript recording-transcript-empty">
              {progress ? <p>正在处理原录音，等待识别结果。</p> : <>
                <p>{item.transcribeFailed ? "转写失败，原录音仍可播放。" : "只留了音频，还没转写。"}</p>
                <div className="recording-actions">
                  <button className="recording-primary" type="button" disabled={busy}
                    onClick={() => transcribe()}>{item.transcribeFailed ? "重试" : "开始转写"}</button>
                  {item.transcribeFailed && <button type="button" disabled={busy} aria-expanded={showEngines}
                    onClick={() => setShowEngines((value) => !value)}>{showEngines ? "收起" : "换引擎转写"}</button>}
                </div>
              </>}
            </div>
          </>}
          {showEngines && <div className="recording-engine-options" aria-label="换引擎转写">
            <button type="button" disabled={busy} onClick={() => transcribe("tencent-flash")}>腾讯云极速版</button>
            <button type="button" disabled={busy} onClick={() => transcribe("doubao-standard")}>豆包录音文件识别 2.0 标准版</button>
            <button type="button" disabled>本地模型 <small>待接入</small></button>
          </div>}
          {item.summary && <><h3 className="recording-text-label">纪要</h3><p className="recording-transcript recording-text">{item.summary}</p>
            <div className="recording-actions"><button type="button" disabled={busy} onClick={exportSummary}>纪要存为笔记</button></div>
            {item.meeting && <MeetingReview key={JSON.stringify(item.meeting)} item={item} name={recordingTitle(item)} folder={folder} busy={busy} />}
          </>}
        </>}
        {progress && <p role="status" className="engine-note">{progress}</p>}
        {item.transcriptionWarning && <p role="status" className="recording-error">{item.transcriptionWarning}</p>}
        {(error || item.transcriptionError) && <p role="alert" className="recording-error">{error || item.transcriptionError}</p>}
      </div>}
    </article>
  </div>;
}

export function RecordingList({ recording, folder, sub, asr, tencent, doubao, summary, onConnect, notice, saveNote }: {
  recording: ReturnType<typeof useRecording>;
  folder: string | null;
  sub: string;
  asr: OnlineEngine;
  tencent: OnlineEngine;
  doubao: OnlineEngine;
  summary: OnlineEngine;
  onConnect: (provider: "tencent-flash" | "doubao-standard") => void;
  notice: (message: string) => void;
  saveNote: (title: string, text: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string> | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { setChecked(null); setSelected(null); setError(null); }, [sub, folder]);
  const selecting = sub === "recycle" && checked !== null;
  const toggleChecked = (id: string) => setChecked((previous) => {
    if (!previous) return previous;
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const deleteChecked = async (ids: string[]) => {
    if (!folder || !ids.length || busyRef.current) return;
    busyRef.current = true;
    setDeleting(true);
    setError(null);
    try {
      if (!await confirm(`将永久删除选中的 ${ids.length} 条录音及其音频和转写记录，无法恢复。`, {
        title: "永久删除？", okLabel: "确认删除", cancelLabel: "取消",
      })) return;
      await invoke("delete_recordings", { folder, ids });
      setChecked(null);
      setSelected(null);
      await recording.reload();
      notice(`已彻底删除 ${ids.length} 条录音`);
    } catch (error) {
      await recording.reload();
      setError({ id: ids[0], message: audioError(error, "删除失败，请重试") });
    } finally {
      busyRef.current = false;
      setDeleting(false);
    }
  };
  useEffect(() => {
    if (recording.recentlySaved) setSelected(recording.recentlySaved);
  }, [recording.recentlySaved]);
  const entries = recording.recordings.filter((item) => {
    const hasWords = Boolean(item.transcript || item.liveCaptions?.length);
    return sub === "recycle" ? item.deleted : !item.deleted &&
      (sub === "transcribed" ? hasWords : sub === "untranscribed" ? !hasWords : true);
  });

  const selectedTrash = entries.filter((item) => checked?.has(item.id)).map((item) => item.id);
  const allSelected = entries.length > 0 && selectedTrash.length === entries.length;

  const act = async (id: string, command: string, params: Record<string, unknown> = {}) => {
    if (!folder || busyRef.current) return false;
    busyRef.current = true;
    setBusy(id);
    setError(null);
    try {
      if (command === "transcribe_recording") {
        const chosen = params.provider === "tencent-flash" ? tencent : params.provider === "doubao-standard" ? doubao : asr;
        if (chosen.provider === "tencent-flash" && (!chosen.appId || !chosen.secretId ||
          !await invoke<boolean>("has_model_key", { engine: "asr-tencent", scope: chosen.scope }))) {
          onConnect("tencent-flash");
          return false;
        }
        if (chosen.provider === "doubao-standard") {
          const state = await invoke<{ settings: unknown; enabled: boolean }>("read_recording_storage", { scope: chosen.scope });
          if (!state.enabled || !state.settings ||
            !await invoke<boolean>("has_model_key", { engine: "asr-doubao", scope: chosen.scope })) {
            onConnect("doubao-standard");
            return false;
          }
        }
        const message = chosen.provider === "doubao-standard"
          ? "闪念会把当前录音临时上传到你配置的私有 TOS 桶，再交给豆包转写，结束后删除临时文件。豆包与 TOS 用量可能计费。继续吗？"
          : "此次转写会把这份原录音上传到你配置的语音识别服务。继续吗？";
        if (!await confirm(message, {
          title: params.confirmAgain ? "重新转写？" : "在线转写", okLabel: "开始转写", cancelLabel: "取消",
        })) return false;
        return await recording.transcribe(id, chosen);
      } else if (command === "summarize_recording") {
        setProgress("正在生成纪要…");
      }
      await invoke(command, { id, folder, ...params });
      await recording.reload();
      if (command === "summarize_recording") notice("纪要已生成");
      return true;
    } catch (error) {
      setError({ id, message: audioError(error, "操作失败，请重试") });
      return false;
    } finally { busyRef.current = false; setProgress(""); setBusy(null); }
  };

  return <section className="recording-list" aria-label="录音列表">
    {recording.saving && <p role="status">正在保存原录音…</p>}
    {recording.phase === "failed" && <div className="engine-card" role="alert">
      <p>录音还在当前会话，请重试保存。</p>
      <button type="button" className="btn-primary" onClick={() => void recording.retry()}>重试保存</button>
      <button type="button" className="btn-ghost" onClick={() => void confirm("丢弃后这份未保存的录音将无法找回。", {
        title: "丢弃未保存的录音？", okLabel: "丢弃", cancelLabel: "取消",
      }).then((discard) => { if (discard) recording.discard(); })}>丢弃</button>
    </div>}
    {recording.loadError && <div role="alert">{recording.loadError} <button onClick={() => void recording.reload()}>重新读取</button></div>}
    {error && selected !== error.id && <p role="alert" className="recording-error">{error.message}</p>}
    <div className={sub === "recycle" ? "count-bar" : "recording-count-row"}>
      <span className={sub === "recycle" ? undefined : "recording-count"}>{sub === "recycle" ? "回收站" : sub === "transcribed" ? "已转写" : sub === "untranscribed" ? "未转写" : "录音"} · {entries.length} 条</span>
      {sub === "recycle" && <div className="card-count-actions">
        {selecting && <>
          <button type="button" className="trash-select-all" disabled={deleting || !entries.length}
            onClick={() => setChecked(new Set(allSelected ? [] : entries.map((item) => item.id)))}>
            {allSelected ? "取消全选" : "全选"}
          </button>
          <button type="button" className="count-export" aria-label="退出多选" title="退出多选"
            disabled={deleting} onClick={() => setChecked(null)}>×</button>
        </>}
        <button type="button" className="count-export" aria-pressed={selecting}
          aria-label={selecting ? "删除所选" : "多选删除"} title={selecting ? "删除所选" : "多选删除"}
          disabled={deleting || !!busy || (selecting ? !selectedTrash.length : !entries.length)}
          onClick={() => {
            if (selecting) void deleteChecked(selectedTrash);
            else { setSelected(null); setChecked(new Set()); }
          }}><FigIcon name="secondary-recycle" /></button>
      </div>}
    </div>
    {entries.length === 0 && <p className="empty-card">{sub === "recycle" ? "回收站是空的" : sub ? "这里还没有录音" : "还没有录音，点上方的话筒图标开始录"}</p>}
    {folder && entries.map((item) => <RecordingCard key={item.id} item={item} open={!selecting && selected === item.id}
      trashSelection={selecting ? { checked: !!checked?.has(item.id), disabled: deleting } : undefined}
      toggle={() => {
        if (selecting) { if (!deleting) toggleChecked(item.id); return; }
        setError(null);
        setSelected(selected === item.id ? null : item.id);
      }}
      folder={folder} busy={!!busy || recording.transcribing.has(item.id)}
      progress={recording.transcribing.has(item.id) ? "正在发送录音，等待转写结果…" : busy === item.id ? progress : ""}
      error={error?.id === item.id ? error.message : ""} asr={asr} summary={summary}
      act={(command, params) => act(item.id, command, params)} onError={(message) => setError(message ? { id: item.id, message } : null)}
      exportSummary={() => { if (item.summary) saveNote(recordingTitle(item)+" · 纪要",item.summary); }}
      exportNote={() => {
        const words = item.transcript || item.liveCaptions?.map((line) => line.text).join("\n");
        if (words) saveNote(recordingTitle(item), words);
      }} />)}
  </section>;
}
