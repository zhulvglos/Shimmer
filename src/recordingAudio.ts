import { invoke } from "@tauri-apps/api/core";

export async function readRecordingAudio(folder: string, id: string): Promise<Uint8Array<ArrayBuffer>> {
  // JSON base64 keeps the same byte representation across WebView2 IPC transports.
  const encoded = await invoke<string>("read_recording_audio", { folder, id });
  const decoded = atob(encoded);
  if (!decoded.length) throw new Error("原录音文件为空");
  return Uint8Array.from(decoded, (byte) => byte.charCodeAt(0));
}

export async function recordingWav(bytes: Uint8Array<ArrayBuffer>, mono16k = false, maxSeconds?: number): Promise<ArrayBuffer> {
  const context = new OfflineAudioContext(1, 1, mono16k ? 16000 : 48000);
  try {
    const audio = await context.decodeAudioData(bytes.buffer.slice(0));
    const channels = mono16k ? 1 : audio.numberOfChannels;
    const samples = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    const frames = maxSeconds === undefined ? audio.length
      : Math.min(audio.length, Math.max(1, Math.floor(maxSeconds * audio.sampleRate)));
    const dataLength = frames * channels * 2;
    const buffer = new ArrayBuffer(44 + dataLength);
    const view = new DataView(buffer);
    const tag = (offset: number, value: string) => {
      for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
    };
    tag(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    tag(8, "WAVE");
    tag(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, audio.sampleRate, true);
    view.setUint32(28, audio.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    tag(36, "data");
    view.setUint32(40, dataLength, true);
    let offset = 44;
    for (let frame = 0; frame < frames; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        let sample = samples[channel][frame];
        if (mono16k && samples.length > 1) {
          sample = 0;
          for (const input of samples) sample += input[frame] / samples.length;
        }
        sample = Math.max(-1, Math.min(1, sample));
        view.setInt16(offset, sample * (sample < 0 ? 32768 : 32767), true);
        offset += 2;
      }
    }
    return buffer;
  } catch {
    throw new Error("无法解码原录音，请检查录音文件是否完整");
  }
}

export function audioBase64(bytes: ArrayBuffer) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.onerror = () => reject(new Error("无法读取转换后的音频"));
    reader.readAsDataURL(new Blob([bytes], { type: "audio/wav" }));
  });
}
