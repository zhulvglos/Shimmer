import { useEffect, useRef, useState, type PointerEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { audioBase64, readRecordingAudio, recordingWav } from "./recordingAudio";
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
      onClick={() => void play()}><span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span></button>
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

function RecordingCard({ item, open, toggle, folder, busy, progress, error, act, exportNote, asr, summary, onError }: {
  item: SavedRecording; open: boolean; toggle: () => void; folder: string; busy: boolean; progress: string; error: string;
  act: (command: string, params?: Record<string, unknown>) => Promise<boolean>;
  exportNote: () => void; asr: OnlineEngine; summary: OnlineEngine; onError: (message: string) => void;
}) {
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
    else setEditing(false);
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

  const transcribe = () =>
    void act("transcribe_recording", { config: modelRequest(asr), confirmAgain: Boolean(item.transcript) });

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
      <header className="recording-entry-head">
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
        <span className={`recording-badge${!item.transcript && !item.transcribeFailed ? " muted" : ""}`}>
          {progress ? "处理中" : item.transcript ? "已转写" : item.transcribeFailed ? "转写失败" : "未转写"}
        </span>
        {!editing && <button type="button" className={`recording-toggle${open ? " recording-toggle-open" : ""}`}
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
          <h3 className="recording-text-label">转写文字 {item.transcriptModel && <span>{item.transcriptModel}</span>}</h3>
          {item.transcript ? <>
            <div className="recording-transcript">
              {item.transcriptSegments?.length ? item.transcriptSegments.map((segment, index) =>
                <p key={index}><button type="button" onClick={() => void player.current?.(segment.startMs / 1000)}>{recordingDuration(segment.startMs)}</button>
                  {segment.speaker && <strong>说话人 {segment.speaker}：</strong>}{segment.text}</p>)
                : <p className="recording-text">{item.transcript}</p>}
            </div>
            <div className="recording-actions">
              <button type="button" disabled={busy} onClick={transcribe}>重新转写</button>
              <button type="button" onClick={exportNote}>保存为笔记</button>
              <button type="button" disabled={busy} onClick={() => void act("summarize_recording", { config: modelRequest(summary) })}>
                {item.summary ? "重新生成纪要" : "生成纪要"}
              </button>
            </div>
          </> : <div className="recording-transcript recording-transcript-empty">
            <p>{item.transcribeFailed ? "转写失败，原录音仍可播放。" : "只留了音频，还没转写。"}</p>
            <div className="recording-actions"><button className="recording-primary" type="button" disabled={busy}
              onClick={transcribe}>{item.transcribeFailed ? "重试转写" : "开始转写"}</button></div>
          </div>}
          {item.summary && <><h3 className="recording-text-label">纪要</h3><p className="recording-transcript recording-text">{item.summary}</p></>}
        </>}
        {progress && <p role="status" className="engine-note">{progress}</p>}
        {error && <p role="alert" className="recording-error">{error}</p>}
      </div>}
    </article>
  </div>;
}

export function RecordingList({ recording, folder, sub, asr, summary, engine, notice, saveNote }: {
  recording: ReturnType<typeof useRecording>;
  folder: string | null;
  sub: string;
  asr: OnlineEngine;
  summary: OnlineEngine;
  engine: "local" | "online";
  notice: (message: string) => void;
  saveNote: (title: string, text: string) => void;
}) {
  const doubao = asr.provider === "doubao-file-v2";
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri() || !doubao) return;
    const stop = listen<string>("shimmer-asr-progress", (event) => {
      if (busyRef.current) setProgress(event.payload);
    });
    return () => { void stop.then((cancel) => cancel()).catch(() => {}); };
  }, [doubao]);
  const entries = recording.recordings.filter((item) => sub === "recycle" ? item.deleted : !item.deleted &&
    (sub === "transcribed" ? !!item.transcript : sub === "untranscribed" ? !item.transcript : true));

  const act = async (id: string, command: string, params: Record<string, unknown> = {}) => {
    if (!folder || busyRef.current) return false;
    busyRef.current = true;
    setBusy(id);
    setError(null);
    try {
      if (command === "transcribe_recording") {
        if (engine !== "online") throw new Error("请在设置中将在线语音识别设为默认引擎");
        const message = doubao ? "闪念会将当前录音转换为 WAV，临时上传到你配置的私有存储供豆包读取。继续转写吗？"
          : "此次转写会把这份原录音上传到你配置的语音识别服务。继续吗？";
        if (!await confirm(message, {
          title: params.confirmAgain ? "重新转写？" : "在线转写", okLabel: "开始转写", cancelLabel: "取消",
        })) return false;
        delete params.confirmAgain;
        if (doubao) {
          const storage = await invoke("read_recording_storage");
          if (!storage) throw new Error("请先在设置 → 转写引擎配置豆包录音暂存");
          setProgress("正在转换当前录音并提交豆包…");
          const wav = await recordingWav(await readRecordingAudio(folder, id), true);
          if (wav.byteLength > 96 * 1024 * 1024) throw new Error("录音转换后超过 96 MB");
          params.wav = await audioBase64(wav);
        } else setProgress("正在转写…");
      } else if (command === "summarize_recording") {
        setProgress("正在生成纪要…");
      }
      await invoke(command, { id, folder, ...params });
      await recording.reload();
      if (command === "transcribe_recording") notice("录音已转写");
      if (command === "summarize_recording") notice("纪要已生成");
      return true;
    } catch (error) {
      setError({ id, message: audioError(error, "操作失败，请重试") });
      if (command === "transcribe_recording") await recording.reload();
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
    <p className="recording-count">{sub === "recycle" ? "回收站" : sub === "transcribed" ? "已转写" : sub === "untranscribed" ? "未转写" : "录音"} · {entries.length} 条</p>
    {entries.length === 0 && <p className="empty-card">{sub ? "这里还没有录音" : "还没有录音，点上方的话筒图标开始录"}</p>}
    {folder && entries.map((item) => <RecordingCard key={item.id} item={item} open={selected === item.id}
      toggle={() => { setError(null); setSelected(selected === item.id ? null : item.id); }}
      folder={folder} busy={!!busy} progress={busy === item.id ? progress : ""}
      error={error?.id === item.id ? error.message : ""} asr={asr} summary={summary}
      act={(command, params) => act(item.id, command, params)} onError={(message) => setError(message ? { id: item.id, message } : null)}
      exportNote={() => item.transcript && saveNote(recordingTitle(item), item.transcript)} />)}
  </section>;
}
