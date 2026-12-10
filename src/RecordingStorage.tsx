import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { audioError } from "./recordings";

type StorageSettings = {
  endpoint: string;
  bucket: string;
  region: string;
  accessKey: string;
  virtualHost: boolean;
};

const empty: StorageSettings = { endpoint: "", bucket: "", region: "", accessKey: "", virtualHost: false };
const fields = [
  ["endpoint", "服务地址", "https://…"],
  ["bucket", "私有存储桶", "桶名"],
  ["region", "区域", "服务商提供的区域 ID"],
  ["accessKey", "访问密钥 ID", "有该桶读写权限的访问密钥 ID"],
] as const;

export function RecordingStorage() {
  const [config, setConfig] = useState(empty);
  const [secret, setSecret] = useState("");
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void invoke<StorageSettings | null>("read_recording_storage").then((value) => {
      if (active && value) { setConfig(value); setSaved(true); }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const apply = async (clear = false) => {
    setBusy(true);
    setMessage("");
    try {
      const settings = { ...config, endpoint: config.endpoint.trim(), bucket: config.bucket.trim(),
        region: config.region.trim(), accessKey: config.accessKey.trim() };
      await invoke("save_recording_storage", { settings: clear ? null : settings, secret: clear ? null : secret });
      if (clear) setConfig(empty);
      setSecret("");
      setSaved(!clear);
      setMessage(clear ? "已清除录音暂存配置" : "已保存。开始转写后才会上传所选录音。");
    } catch (error) { setMessage(audioError(error, "无法保存录音暂存配置")); }
    finally { setBusy(false); }
  };

  return <details className="recording-storage">
    <summary>豆包录音暂存 · {saved ? "已配置" : "未配置"}</summary>
    <p className="engine-note">填写你自己的 S3 兼容私有桶。闪念提交转写后会尝试删除临时文件，建议给 shimmer-transcription/ 配置自动过期规则。</p>
    {fields.map(([field, label, placeholder]) => <label className="engine-field" key={field}>
      <span>{label}</span>
      <input value={config[field]} placeholder={placeholder} onChange={(event) => setConfig({ ...config, [field]: event.target.value })} />
    </label>)}
    <label className="engine-field">
      <span>访问密钥 Secret</span>
      <input type="password" autoComplete="off" value={secret} placeholder={saved ? "留空保留已保存的密钥" : "存入 Windows 凭据管理器"}
        onChange={(event) => setSecret(event.target.value)} />
    </label>
    <label className="engine-note"><input type="checkbox" checked={config.virtualHost}
      onChange={(event) => setConfig({ ...config, virtualHost: event.target.checked })} /> 桶名放在域名前（Virtual-hosted style）</label>
    <div className="engine-actions">
      <button type="button" className="btn-ghost" disabled={busy || fields.some(([key]) => !config[key].trim()) || (!saved && !secret.trim())}
        onClick={() => void apply()}>保存暂存配置</button>
      {saved && <button type="button" className="btn-ghost" disabled={busy} onClick={() => void apply(true)}>清除暂存配置</button>}
    </div>
    {message && <p className="engine-note" role="status">{message}</p>}
  </details>;
}
