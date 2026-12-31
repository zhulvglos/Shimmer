import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { DeviceOpt, OnlineEngine } from "./App";
import { audioBase64, readRecordingAudio, recordingWav } from "./recordingAudio";

import { startLiveCaptions, type Caption } from "./liveCaptions";

import { recordingLocalTime } from "./meetingTasks";
export const DEFAULT_RECORDINGS = "数据文件夹 / recordings";

export interface SavedRecording {
  id: string;
  createdAt: number;
  duration: number;
  path: string;
  title?: string;
  transcript?: string;
  transcriptModel?: string;
  transcriptSegments?: { text: string; startMs: number; speaker?: string }[];
  liveCaptions?: Caption[];
  hadLiveCaptions?: boolean;
  summary?: string;
  recordedLocal?: string;
  meeting?: import("./meetingTasks").Meeting;
  transcribeFailed: boolean;
  transcriptionError?: string;
  transcriptionWarning?: string;
  deleted: boolean;
}

type Pending = { id: string; createdAt: number; duration: number; blob: Blob; liveCaptions: Caption[]; usedCaptions: boolean };
type Capture = { recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; createdAt: number; runningAt: number; elapsed: number };

export function recordingDuration(milliseconds: number) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function modelRequest(engine: OnlineEngine) {
  return { apiUrl: engine.apiUrl.trim(), modelId: engine.modelId.trim(), provider: engine.provider,
    appId: engine.appId?.trim(), secretId: engine.secretId?.trim(), scope: engine.scope, credential: engine.credential };
}

export function audioError(error: unknown, fallback: string) {
  return typeof error === "string" ? error : error instanceof Error ? error.message : fallback;
}

export function useMicrophones() {
  const [devices, setDevices] = useState<DeviceOpt[]>([{ id: "default", label: "系统默认麦克风" }]);
  useEffect(() => {
    let mounted = true;
    const media = navigator.mediaDevices;
    if (!media) return;
    const update = () => void media.enumerateDevices().then((items) => {
      if (!mounted) return;
      setDevices([{ id: "default", label: "系统默认麦克风" }, ...items.filter((item) =>
        item.kind === "audioinput" && item.deviceId && item.deviceId !== "default" && item.deviceId !== "communications")
        .map((item, index) => ({ id: item.deviceId, label: item.label || `麦克风 ${index + 1}` }))]);
    }).catch(() => {});
    update();
    media.addEventListener("devicechange", update);
    window.addEventListener("shimmer-microphones", update);
    return () => {
      mounted = false;
      media.removeEventListener("devicechange", update);
      window.removeEventListener("shimmer-microphones", update);
    };
  }, []);
  return devices;
}

function asBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function useRecording(folder: string | null, output: string, mic: string, notice: (message: string, milliseconds?: number) => void,
  chooseAutoTranscription: () => Promise<OnlineEngine | undefined>,
  getCaptionConfig: () => Promise<OnlineEngine | undefined>) {
  const capture = useRef<Capture | null>(null);
  const [captionState, setCaptionState] = useState<"off" | "connecting" | "on">("off");
  const [captionError, setCaptionError] = useState("");
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [draftCaption, setDraftCaption] = useState("");
  const finalCaptions = useRef<Caption[]>([]);
  const usedCaptions = useRef(false);
  const streaming = useRef<{ abort: AbortController; session?: Awaited<ReturnType<typeof startLiveCaptions>>; ending?: Promise<void> } | null>(null);
  const pending = useRef<Pending | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const currentFolder = useRef(folder);
  currentFolder.current = folder;
  const [phase, setPhase] = useState<"idle" | "recording" | "paused" | "saving" | "failed">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [recentlySaved, setRecentlySaved] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<SavedRecording[]>([]);
  const [loadError, setLoadError] = useState("");
  const jobs = useRef(new Set<string>());
  const [transcribing, setTranscribing] = useState<ReadonlySet<string>>(new Set());
  const autoPending = useRef(false);
  const reload = async () => {
    if (!isTauri() || !folder) return;
    try {
      const entries = await invoke<SavedRecording[]>("list_recordings", { folder });
      if (alive.current && currentFolder.current === folder) { setRecordings(entries); setLoadError(""); }
    } catch (error) {
      if (alive.current && currentFolder.current === folder) setLoadError(audioError(error, "无法读取录音列表，请重试"));
    }
  };
  useEffect(() => {
    alive.current = true;
    setRecentlySaved(null);
    setRecordings([]);
    setLoadError("");
    void reload();
    return () => {
      alive.current = false;
      streaming.current?.abort.abort();
      streaming.current = null;
      const current = capture.current;
      capture.current = null;
      if (current?.recorder.state !== "inactive") current?.recorder.stop();
      current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, [folder]);
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = window.setInterval(() => {
      const current = capture.current;
      if (current) setElapsed(current.elapsed + Date.now() - current.runningAt);
    }, 125);
    return () => window.clearInterval(timer);
  }, [phase]);

  const transcribe = async (id: string, config: OnlineEngine) => {
    if (!folder || jobs.current.has(id)) return false;
    jobs.current.add(id);
    setTranscribing(new Set(jobs.current));
    try {
      let wav: string | undefined;
      if (config.provider === "tencent-flash" || config.provider === "doubao-standard") {
        const pcm = await recordingWav(await readRecordingAudio(folder, id), true);
        const maxMb = config.provider === "tencent-flash" ? 100 : 512;
        if (pcm.byteLength > maxMb * 1_000_000) throw new Error(`录音转换后超过 ${maxMb} MB`);
        wav = await audioBase64(pcm);
      }
      if (!alive.current || currentFolder.current !== folder) return false;
      const saved = await invoke<SavedRecording>("transcribe_recording", { id, folder, config: modelRequest(config), wav });
      if (alive.current && currentFolder.current === folder) {
        setRecordings((items) => items.map((item) => item.id === saved.id ? saved : item));
        notice("录音已转写");
      }
      return true;
    } catch (error) {
      await reload();
      throw error;
    } finally {
      jobs.current.delete(id);
      if (alive.current) setTranscribing(new Set(jobs.current));
    }
  };

  const afterSave = async (id: string) => {
    autoPending.current = true;
    try {
      const config = await chooseAutoTranscription();
      autoPending.current = false;
      if (config && alive.current && currentFolder.current === folder) {
        notice("录音已保存，正在转写…");
        await transcribe(id, config);
      }
    } catch (error) {
      if (alive.current && currentFolder.current === folder) {
        notice(`原录音已保存：${audioError(error, "转写失败，可以重试")}`, 5200);
      }
    } finally { autoPending.current = false; }
  };

  const save = async () => {
    if (!pending.current || !folder || busy.current) return;
    busy.current = true;
    const { blob, usedCaptions, ...entry } = pending.current;
    setPhase("saving");
    try {
      const audio = await asBase64(blob);
      const saved = await invoke<SavedRecording>("save_recording", {
        ...entry, recordedLocal: recordingLocalTime(entry.createdAt), audio, hadLiveCaptions: usedCaptions, folder, output: output === DEFAULT_RECORDINGS ? null : output,
      });
      if (!alive.current || currentFolder.current !== folder) return;
      setRecentlySaved(saved.id);
      setRecordings((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);
      pending.current = null;
      setPhase("idle");
      notice("录音已保存");
      if (!saved.hadLiveCaptions && !saved.liveCaptions?.length) void afterSave(saved.id);
    } catch (error) {
      setPhase("failed");
      notice(audioError(error, "保存录音失败，请重试"));
    } finally { busy.current = false; }
  };

  const toggle = async () => {
    const current = capture.current;
    if (current) {
      if (current.recorder.state === "paused") {
        current.recorder.resume();
        current.runningAt = Date.now();
        setPhase("recording");
      } else if (current.recorder.state === "recording") {
        current.recorder.pause();
        current.elapsed += Date.now() - current.runningAt;
        setElapsed(current.elapsed);
        setPhase("paused");
      }
      return;
    }
    if (busy.current || pending.current || autoPending.current) return;
    if (!isTauri() || !folder) { notice("请在闪念桌面版打开本地数据目录后录音"); return; }
    busy.current = true;
    let stream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia) { notice("当前 WebView 无法访问麦克风，请更新 WebView2"); return; }
      const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find((mime) => MediaRecorder.isTypeSupported(mime));
      if (!mimeType) { notice("此设备暂不支持 WebM 录音"); return; }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: !mic || mic === "default" || mic === "mic-array" ? true : { deviceId: { exact: mic } },
      });
      if (!alive.current || currentFolder.current !== folder) { stream.getTracks().forEach((track) => track.stop()); return; }
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
      const now = Date.now();
      const session = { recorder, stream, chunks: [] as Blob[], createdAt: now, runningAt: now, elapsed: 0 };
      recorder.ondataavailable = (event) => { if (event.data.size) session.chunks.push(event.data); };
      recorder.start(1000);
      capture.current = session;
      setElapsed(0);
      setCaptionState("off");
      setCaptionError("");
      setCaptions([]);
      setDraftCaption("");
      finalCaptions.current = [];
      usedCaptions.current = false;
      setPhase("recording");
      window.dispatchEvent(new Event("shimmer-microphones"));
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") notice("麦克风访问被拒绝，请在 Windows 设置允许桌面应用访问麦克风");
      else if (name === "NotFoundError" || name === "OverconstrainedError") notice("找不到所选麦克风，请连接麦克风或切换为系统默认");
      else if (name === "NotReadableError") notice("麦克风暂时无法读取，请检查设备是否被占用");
      else notice("无法启动录音，请检查麦克风和 WebView2");
    } finally { busy.current = false; }
  };

  const finishCaptions = async (discard = false) => {
    const live = streaming.current;
    if (!live) return;
    try {
      if (!discard && live.session) {
        live.ending ??= live.session.finish();
        await live.ending;
      }
    } finally {
      live.abort.abort();
      if (streaming.current === live) {
        streaming.current = null;
        setCaptionState("off");
        setDraftCaption("");
      }
    }
  };

  const toggleCaptions = async () => {
    const current = capture.current;
    if (!current) return;
    if (streaming.current) { await finishCaptions(); return; }
    const live: { abort: AbortController; session?: Awaited<ReturnType<typeof startLiveCaptions>>; ending?: Promise<void> } = { abort: new AbortController() };
    streaming.current = live;
    setCaptionState("connecting");
    setCaptionError("");
    const fail = (message: string) => {
      if (streaming.current !== live || live.abort.signal.aborted) return;
      setCaptionError(message);
      void finishCaptions(true);
    };
    try {
      const config = await getCaptionConfig();
      if (live.abort.signal.aborted) return;
      if (!config) { void finishCaptions(true); return; }
      live.session = await startLiveCaptions(config, current.stream,
        () => capture.current === current && current.recorder.state === "recording",
        () => current.elapsed + (current.recorder.state === "recording" ? Date.now() - current.runningAt : 0),
        (line, final) => {
          if (streaming.current !== live) return;
          if (final && line.text) {
            finalCaptions.current = [...finalCaptions.current, line];
            setCaptions(finalCaptions.current);
          }
          setDraftCaption(final ? "" : line.text);
        }, fail, live.abort.signal);
      if (!live.abort.signal.aborted) {
        usedCaptions.current = true;
        setCaptionState("on");
      }
    } catch (error) { fail(audioError(error, "无法开启实时字幕，录音会继续")); }
  };

  const end = (discard: boolean) => {
    const current = capture.current;
    if (!current) return;
    capture.current = null;
    const duration = current.elapsed + (current.recorder.state === "recording" ? Date.now() - current.runningAt : 0);
    setPhase("saving");
    const captionsFinished = finishCaptions(discard);
    current.recorder.onstop = async () => {
      current.stream.getTracks().forEach((track) => track.stop());
      if (discard) { setPhase("idle"); return; }
      const blob = new Blob(current.chunks, { type: "audio/webm" });
      if (!blob.size) { setPhase("idle"); notice("未采集到音频，请重新录音"); return; }
      await captionsFinished;
      pending.current = { id: crypto.randomUUID(), createdAt: current.createdAt, duration, blob,
        liveCaptions: finalCaptions.current, usedCaptions: usedCaptions.current };
      void save();
    };
    current.recorder.stop();
  };
  return {
    active: phase === "recording" || phase === "paused", paused: phase === "paused",
    time: recordingDuration(elapsed), toggle, end, phase, recordings, recentlySaved, reload, loadError, saving: phase === "saving",
    retry: save, transcribe, transcribing,
    captionState, captionError, captions, draftCaption, toggleCaptions,
    discard: () => { pending.current = null; setPhase("idle"); },
  };
}
