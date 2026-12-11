import { invoke } from "@tauri-apps/api/core";
import type { OnlineEngine } from "./App";
import { modelRequest } from "./recordings";

export type Caption = { text: string; startMs: number };

type Message = {
  code: number;
  final?: number;
  result?: { slice_type: number; voice_text_str: string; start_time: number };
};

async function connect(config: OnlineEngine, sample: boolean, receive: (result: NonNullable<Message["result"]>) => void,
  failed: (message: string) => void, signal?: AbortSignal, secret?: string) {
  const { url, wav } = await invoke<{ url: string; wav?: string }>("prepare_live_caption", { config: modelRequest(config), sample, secret });
  signal?.throwIfAborted();
  const socket = new WebSocket(url);
  let done = false;
  let ready = false;
  let ending = false;
  let finishResult: () => void = () => {};
  const close = () => {
    done = true;
    socket.close();
    finishResult();
  };
  signal?.addEventListener("abort", close, { once: true });
  try {
    await new Promise<void>((resolve, reject) => {
      const connectionTimeout = window.setTimeout(() => {
        reject(new Error("实时字幕连接超时"));
        close();
      }, 12000);
      const fail = (message: string) => {
        if (!ready) reject(new Error(message));
        else if (!done) failed(message);
        close();
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as Message;
          if (message.code !== 0) {
            fail(message.code === 4004 ? "腾讯云实时语音识别额度已用完" : `腾讯云实时识别失败（错误码 ${message.code}）`);
            return;
          }
          if (!ready) { ready = true; clearTimeout(connectionTimeout); resolve(); }
          if (message.result?.voice_text_str) receive(message.result);
          if (message.final === 1) close();
        } catch { fail("无法读取腾讯云实时识别结果"); }
      };
      socket.onerror = () => fail("无法连接腾讯云实时识别");
      socket.onclose = () => {
        clearTimeout(connectionTimeout);
        signal?.removeEventListener("abort", close);
        if (!done) fail(ending ? "实时字幕尚未接收完整" : "实时字幕已断开");
        else if (!ready) reject(new Error("实时字幕连接已结束"));
      };
    });
  } catch (error) {
    close();
    throw error;
  }
  return {
    wav,
    send(data: ArrayBuffer) {
      if (socket.readyState !== WebSocket.OPEN || ending || done) return;
      if (socket.bufferedAmount > 128_000) {
        failed("实时字幕网络拥堵，录音会继续");
        close();
        return;
      }
      socket.send(data);
    },
    close,
    finish() {
      if (socket.readyState !== WebSocket.OPEN || ending || done) return Promise.resolve();
      ending = true;
      return new Promise<void>((resolve) => {
        const timer = window.setTimeout(close, 2600);
        finishResult = () => { clearTimeout(timer); resolve(); };
        socket.send(JSON.stringify({ type: "end" }));
      });
    },
  };
}

export async function startLiveCaptions(
  config: OnlineEngine, stream: MediaStream, isRecording: () => boolean, getOffset: () => number,
  receive: (caption: Caption, final: boolean) => void, failed: (message: string) => void, signal: AbortSignal,
) {
  let offset = 0;
  const session = await connect(config, false, (result) => {
    receive({ text: result.voice_text_str.trim(), startMs: offset + (result.start_time ?? 0) }, result.slice_type === 2);
  }, failed, signal);
  let context: AudioContext | undefined;
  try {
    const audio = new AudioContext({ sampleRate: 16000 });
    context = audio;
    const source = audio.createMediaStreamSource(stream);
    const processor = audio.createScriptProcessor(2048, 1, 1);
    // Tencent recommends 200 ms per frame for 16 kHz, 16-bit mono PCM.
    let pcm = new DataView(new ArrayBuffer(6400));
    let bytes = 0;
    processor.onaudioprocess = (event) => {
      if (!isRecording()) return;
      const samples = event.inputBuffer.getChannelData(0);
      for (const value of samples) {
        const sample = Math.min(1, Math.max(-1, value));
        pcm.setInt16(bytes, sample * (sample < 0 ? 32768 : 32767), true);
        bytes += 2;
        if (bytes === pcm.byteLength) {
          session.send(pcm.buffer as ArrayBuffer);
          pcm = new DataView(new ArrayBuffer(6400));
          bytes = 0;
        }
      }
    };
    offset = getOffset();
    source.connect(processor);
    processor.connect(audio.destination);
    await audio.resume();
    signal.throwIfAborted();
    const release = () => {
      processor.onaudioprocess = null;
      processor.disconnect();
      source.disconnect();
      signal.removeEventListener("abort", release);
      if (audio.state !== "closed") void audio.close();
    };
    signal.addEventListener("abort", release, { once: true });
    return { async finish() {
      release();
      if (bytes) session.send((pcm.buffer as ArrayBuffer).slice(0, bytes));
      await session.finish();
    } };
  } catch (error) {
    if (context && context.state !== "closed") void context.close();
    session.close();
    throw error;
  }
}

export async function testLiveCaptions(config: OnlineEngine, secret: string) {
  let final = "";
  let failure = "";
  const session = await connect(config, true, (result) => {
    if (result.slice_type === 2) final = [final, result.voice_text_str].filter(Boolean).join(" ");
  }, (message) => { failure = message; }, undefined, secret);
  try {
    const wav = Uint8Array.from(atob(session.wav ?? ""), (char) => char.charCodeAt(0));
    const view = new DataView(wav.buffer);
    let pcm: Uint8Array<ArrayBuffer> | undefined;
    for (let index = 12; index + 8 <= wav.length;) {
      const length = view.getUint32(index + 4, true);
      if (String.fromCharCode(...wav.slice(index, index + 4)) === "data") {
        pcm = wav.slice(index + 8, index + 8 + length);
        break;
      }
      index += 8 + length + length % 2;
    }
    if (!pcm?.length) throw new Error("无法读取内置测试音频");
    for (let index = 0; index < pcm.length && !failure; index += 6400) {
      session.send(pcm.slice(index, index + 6400).buffer);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    await session.finish();
    if (failure || !final.trim()) throw new Error(failure || "实时识别未返回测试文字");
    return final;
  } finally { session.close(); }
}
