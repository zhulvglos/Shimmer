import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import type { OnlineEngine } from "./App";
import { audioError, modelRequest, recordingDuration, type useRecording } from "./recordings";

export function RecordingList({ recording, folder, sub, asr, summary, engine, notice }: {
  recording: ReturnType<typeof useRecording>;
  folder: string | null;
  sub: string;
  asr: OnlineEngine;
  summary: OnlineEngine;
  engine: "local" | "online";
  notice: (message: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [audio, setAudio] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url); }, [audio]);
  const entries = recording.recordings.filter((item) => sub === "recycle" ? item.deleted : !item.deleted &&
    (sub === "transcribed" ? !!item.transcript : sub === "untranscribed" ? !item.transcript : true));

  const act = async (id: string, command: string, params: Record<string, unknown> = {}) => {
    if (!folder || busy) return;
    setBusy(id);
    setError("");
    try {
      if (command === "transcribe_recording") {
        if (engine !== "online") { setError("请在设置中将在线语音识别设为默认引擎"); return; }
        if (!await confirm("此次转写会把这份原录音上传到你配置的语音识别服务。继续吗？", {
          title: "在线转写", okLabel: "上传并转写", cancelLabel: "取消",
        })) return;
      }
      if (command === "read_recording_audio") {
        const bytes = await invoke<ArrayBuffer>("read_recording_audio", { id, folder });
        setAudio({ id, url: URL.createObjectURL(new Blob([bytes], { type: "audio/webm" })) });
      } else {
        await invoke(command, { id, folder, ...params });
        if (command === "move_recording_to_trash" && audio?.id === id) setAudio(null);
        if (command === "transcribe_recording") notice("录音已转写");
        if (command === "summarize_recording") notice("摘要已生成");
      }
    } catch (error) { setError(audioError(error, "操作失败，请重试")); }
    finally {
      if (command !== "read_recording_audio") await recording.reload();
      setBusy(null);
    }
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
    {error && <p role="alert" className="recording-error">{error}</p>}
    <p className="recording-count">{sub === "recycle" ? "回收站" : sub === "transcribed" ? "已转写" : sub === "untranscribed" ? "未转写" : "录音"} · {entries.length} 条</p>
    {entries.length === 0 && <p className="empty-card">{sub ? "这里还没有录音" : "还没有录音，点上方的话筒图标开始录"}</p>}
    {entries.map((item) => <article className="tcard recording-entry" key={item.id}>
      <button type="button" className="recording-entry-title" onClick={() => setSelected(selected === item.id ? null : item.id)} aria-expanded={selected === item.id}>
        <span><strong>录音 {new Date(item.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</strong>
          <small>时长 {recordingDuration(item.duration)}</small></span>
        <span>{item.transcribeFailed ? "转写失败" : item.transcript ? "已转写" : "未转写"}</span>
      </button>
      {selected === item.id && <div className="recording-entry-detail">
        {item.deleted ? <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void act(item.id, "move_recording_to_trash", { restore: true })}>恢复</button> : <>
          <div className="engine-actions">
            <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void act(item.id, "read_recording_audio")}>播放原录音</button>
            {!item.transcript && <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void act(item.id, "transcribe_recording", { config: modelRequest(asr) })}>
              {item.transcribeFailed ? "重试转写" : "转写"}
            </button>}
            <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void act(item.id, "move_recording_to_trash", { restore: false })}>移到回收站</button>
          </div>
          {audio?.id === item.id && <audio key={audio.url} controls autoPlay src={audio.url} aria-label="原录音播放器" />}
          {item.transcript && <>
            <h3>转写正文</h3>
            <p className="recording-text">{item.transcript}</p>
            <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void act(item.id, "summarize_recording", { config: modelRequest(summary) })}>
              {item.summary ? "重新生成摘要" : "生成摘要"}
            </button>
          </>}
          {item.summary && <><h3>摘要</h3><p className="recording-text">{item.summary}</p></>}
        </>}
        {busy === item.id && <p role="status">正在处理…</p>}
        <p className="engine-note recording-text" title={item.path}>{item.path}</p>
      </div>}
    </article>)}
  </section>;
}
