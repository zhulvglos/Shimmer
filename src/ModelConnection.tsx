import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { OnlineEngine } from "./App";
import { audioError, modelRequest } from "./recordings";

export function ModelConnection({ engine, config }: { engine: "asr" | "summary"; config: OnlineEngine }) {
  const profileCredential = engine === "summary" ? config.credential : undefined;
  const tencent = engine === "asr" && config.provider === "tencent-flash";
  const doubao = engine === "asr" && config.provider === "doubao-standard";
  const credential = tencent ? "asr-tencent" : doubao ? "asr-doubao" : profileCredential ?? engine;
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let live = true;
    void invoke<boolean>("has_model_key", { engine: credential }).then((exists) => { if (live) setSaved(exists); }).catch(() => {});
    return () => { live = false; };
  }, [credential]);
  const save = async (secret: string) => {
    await invoke("set_model_key", { engine: credential, secret });
    setSaved(!!secret.trim());
    setKey("");
  };
  const run = async (mode: "save" | "clear" | "test") => {
    setBusy(true);
    setMessage("");
    try {
      if (mode === "clear") { await save(""); setMessage("已清除保存的密钥"); return; }
      if (key.trim()) await save(key);
      if (mode === "save") { setMessage("密钥已保存到 Windows 凭据管理器"); return; }
      if (tencent && (!config.appId?.trim() || !config.secretId?.trim())) {
        setMessage("请先填写腾讯云 AppID 和 SecretId。");
        return;
      }
      const result = await invoke<string>("test_model_connection", { engine: engine === "summary" ? credential : engine, config: modelRequest(config) });
      setMessage(`连接成功 · ${result}`);
    } catch (error) { setMessage(audioError(error, "操作失败，请在 Windows 版检查模型设置")); }
    finally { setBusy(false); }
  };
  return <>
    <label className="engine-field">
      <span>{tencent ? "SecretKey" : "API Key"}</span>
      <input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)}
        placeholder={saved ? "密钥已安全保存，可填写新密钥替换" : "填写服务商提供的密钥"} />
    </label>
    <div className="engine-actions">
      <button type="button" className="btn-ghost" disabled={busy || !key.trim()} onClick={() => void run("save")}>保存密钥</button>
      {saved && <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run("clear")}>清除密钥</button>}
      <button type="button" className="btn-primary" disabled={busy || !(key.trim() || saved)}
        onClick={() => void run("test")}>{busy ? "正在处理…" : "测试连接"}</button>
    </div>
    {message && <p className="engine-note recording-text" role="status">{message}</p>}
  </>;
}
