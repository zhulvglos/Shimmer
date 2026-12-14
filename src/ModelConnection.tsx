import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { OnlineEngine } from "./App";
import { audioError, modelRequest } from "./recordings";

export function ModelConnection({ config, onSaved }: { config: OnlineEngine; onSaved: (saved: boolean) => void }) {
  const { scope, credential = "summary" } = config;
  const complete = !!(scope && config.apiUrl.trim() && config.modelId.trim());
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!scope) return;
    let live = true;
    void invoke<boolean>("has_model_key", { engine: credential, scope }).then((exists) => { if (live) { setSaved(exists); onSaved(exists); } }).catch(() => {});
    return () => { live = false; };
  }, [credential, scope]);
  const save = async (secret: string) => {
    await invoke("set_model_key", { engine: credential, scope, secret });
    setSaved(!!secret.trim());
    onSaved(!!secret.trim());
    setKey("");
  };
  const run = async (mode: "save" | "clear" | "test") => {
    setBusy(true);
    setMessage("");
    try {
      if (mode === "clear") { await save(""); setMessage("已清除保存的密钥"); return; }
      if (key.trim()) await save(key);
      if (mode === "save") { setMessage("密钥已保存到 Windows 凭据管理器"); return; }
      const result = await invoke<string>("test_model_connection", { engine: credential, config: modelRequest(config) });
      setMessage(`连接成功 · ${result}`);
    } catch (error) { setMessage(audioError(error, "操作失败，请在 Windows 版检查模型设置")); }
    finally { setBusy(false); }
  };
  return <>
    <label className="engine-field">
      <span>API Key</span>
      <input type="password" disabled={!scope || busy} autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)}
        placeholder={saved ? "密钥已安全保存，可填写新密钥替换" : "填写服务商提供的密钥"} />
    </label>
    <div className="engine-actions">
      <button type="button" className="btn-ghost" disabled={busy || !complete || !(key.trim() || saved)}
        onClick={() => void run("test")}>{busy ? "正在处理…" : "测试连接"}</button>
      <button type="button" className="btn-primary" disabled={busy || !complete || !key.trim()} onClick={() => void run("save")}>
        {saved && !key.trim() ? "已保存 · 正在使用" : "保存密钥"}
      </button>
      {saved && <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run("clear")}>清除密钥</button>}
    </div>
    {message && <p className="engine-note recording-text" role="status">{message}</p>}
  </>;
}
