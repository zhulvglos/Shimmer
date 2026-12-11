import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DOUBAO_ASR_DEFAULTS, type OnlineEngine } from "./App";
import { audioError, modelRequest } from "./recordings";
import { testLiveCaptions } from "./liveCaptions";

type TosSettings = { bucket: string; region: string; accessKey: string };
type SpeechProvider = "tencent-flash" | "doubao-standard";
const emptyTos: TosSettings = { bucket: "", region: "", accessKey: "" };
const fields = [
  ["bucket", "桶名", "你的 TOS 私有桶名"],
  ["region", "区域", "如 cn-beijing"],
  ["accessKey", "Access Key ID", ""],
] as const;
export const speechName = (provider: SpeechProvider) => provider === "tencent-flash" ? "腾讯云极速版" : "豆包标准版 2.0";

export function SpeechConnection({ provider, active, tencent, captionSetup, select, saved, cancel }: {
  provider: SpeechProvider;
  active: SpeechProvider;
  tencent: OnlineEngine;
  captionSetup?: boolean;
  cancel?: () => void;
  select?: (value: SpeechProvider) => void;
  saved: (config: OnlineEngine, activate: boolean) => void;
}) {
  const [config, setConfig] = useState(tencent);
  const [storage, setStorage] = useState(emptyTos);
  const [bucketKey, setBucketKey] = useState("");
  const [secret, setSecret] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [hasStorage, setHasStorage] = useState(false);
  const [uploadsEnabled, setUploadsEnabled] = useState(false);
  const [savedAccessKey, setSavedAccessKey] = useState("");
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [flashStatus, setFlashStatus] = useState("待验证");
  const [liveStatus, setLiveStatus] = useState("待验证");
  const doubao = provider === "doubao-standard";
  const scope = tencent.scope;
  const engine = doubao ? "asr-doubao" : "asr-tencent";
  const connected = hasKey && (doubao ? hasStorage : !!(tencent.appId && tencent.secretId));

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [key, tosState] = await Promise.all([
          invoke<boolean>("has_model_key", { engine, scope }),
          doubao ? invoke<{ settings: TosSettings | null; uploadEnabled: boolean }>("read_recording_storage", { scope }) : null,
        ]);
        if (!live) return;
        setHasKey(key);
        setUploadsEnabled(!!tosState?.uploadEnabled);
        const tos = tosState?.settings;
        if (tos) {
          setStorage(tos);
          setHasStorage(true);
          setSavedAccessKey(tos.accessKey);
        }
      } catch (error) { if (live) setMessage(audioError(error, "无法读取语音配置")); }
      finally { if (live) setChecking(false); }
    };
    if (scope) void load();
    else setChecking(false);
    return () => { live = false; };
  }, [engine, doubao, scope]);

  const currentConfig = doubao ? { ...DOUBAO_ASR_DEFAULTS, scope } : { ...config,
    appId: config.appId?.trim(), secretId: config.secretId?.trim() };
  const ready = !!scope && !!(hasKey || secret.trim()) && (doubao
    ? fields.every(([field]) => storage[field].trim()) && (bucketKey.trim() || hasStorage && storage.accessKey.trim() === savedAccessKey)
    : /^\d+$/.test(currentConfig.appId ?? "") && /^[a-z0-9]+$/i.test(currentConfig.secretId ?? ""));
  const edited = doubao ? !!(secret.trim() || bucketKey.trim()) :
    !!secret.trim() || currentConfig.appId !== (tencent.appId ?? "") || currentConfig.secretId !== (tencent.secretId ?? "");

  const run = async (action: "test" | "save" | "disconnect") => {
    setBusy(true);
    setMessage("");
    try {
      if (action === "disconnect") {
        await invoke("set_model_key", { engine, scope, secret: "" });
        setHasKey(false);
        if (doubao) {
          await invoke("save_recording_storage", { settings: null, scope });
          setHasStorage(false);
          setSavedAccessKey("");
          setStorage(emptyTos);
          setBucketKey("");
        }
        setSecret("");
        setFlashStatus("待验证");
        setLiveStatus("待验证");
        setMessage("已断开此语音服务");
      } else if (action === "test") {
        if (doubao) {
          if (!uploadsEnabled) {
            setMessage("暂存上传尚未启用，等待确认费用控制方案后可测试完整流程。");
            return;
          }
          const result = await invoke<string>("test_model_connection", { engine: "asr", config: modelRequest(currentConfig) });
          setMessage(`豆包与 TOS 连接成功 · ${result}`);
          return;
        }
        setFlashStatus("测试中");
        setLiveStatus("测试中");
        const results = await Promise.allSettled([
          invoke<string>("test_model_connection", { engine: "asr", config: modelRequest(currentConfig), secret })
            .then(() => setFlashStatus("可用"), (error) => setFlashStatus(audioError(error, "测试失败"))),
          testLiveCaptions(currentConfig, secret)
            .then(() => setLiveStatus("可用"), (error) => setLiveStatus(audioError(error, "测试失败"))),
        ]);
        if (results.some((result) => result.status === "rejected")) setMessage("有一项测试未完成，请重试。");
      } else {
        if (!ready) return;
        if (doubao) {
          const region = storage.region.trim();
          if (!/^cn-[a-z0-9-]+$/.test(region)) throw new Error("请填写 TOS 中国大陆区域 ID，如 cn-beijing");
          const settings = { bucket: storage.bucket.trim(), region, accessKey: storage.accessKey.trim(),
            endpoint: `https://tos-s3-${region}.volces.com`, virtualHost: true };
          await invoke("save_recording_storage", { settings, secret: bucketKey, scope });
          setHasStorage(true);
          setSavedAccessKey(settings.accessKey);
        }
        if (secret.trim()) await invoke("set_model_key", { engine, scope, secret });
        setHasKey(true);
        setSecret("");
        setBucketKey("");
        saved(currentConfig, !captionSetup && (!doubao || uploadsEnabled));
        setMessage(doubao && !uploadsEnabled ? "配置已保存。暂存上传停用期间，当前转写引擎保持不变。" : "配置已保存");
      }
    } catch (error) { setMessage(audioError(error, "语音服务操作失败")); }
    finally { setBusy(false); }
  };

  return <div className="speech-settings">
    <div className="engine-head">
      <strong>{captionSetup ? "连接腾讯云实时字幕" : "录完后转写引擎"}</strong>
      <span className="engine-badge">{checking ? "检查中" : connected ? "已连接" : "未连接"}</span>
    </div>
    {!captionSetup && <select aria-label="录完后转写引擎" className="device-select speech-select"
      value={provider} onChange={(event) => select?.(event.target.value as SpeechProvider)} disabled={busy}>
      <option value="tencent-flash">腾讯云极速版（默认）{!doubao ? connected ? " · 已连接" : " · 未连接" : ""}</option>
      <option value="doubao-standard">豆包标准版 2.0{doubao ? connected ? " · 已连接" : " · 未连接" : ""}</option>
    </select>}
    {provider !== active && !captionSetup && <p className="engine-note">当前使用 {speechName(active)} · 正在配置 {speechName(provider)}</p>}
    <p className="engine-note">{captionSetup ? "录音还在继续。连接后从当时开始出字幕。" :
      "未开启字幕时，录音停止后先保存，再使用当前引擎转写。开启过字幕时，可在录音详情里转写整段。"}</p>
    {!connected && !captionSetup && <p className="speech-account-help">
      还没有{doubao ? "火山引擎" : "腾讯云"}账号？ <a href={doubao ? "https://console.volcengine.com/speech/new/" : "https://console.cloud.tencent.com/asr"}
        target="_blank" rel="noreferrer">去注册并开通语音识别 ›</a>
      <small>{doubao ? "开通后获取识别凭据，并创建一个 TOS 私有桶" : "开通后在控制台获取 AppID、SecretId、SecretKey"}</small>
    </p>}
    {!doubao && <>
      <label className="engine-field"><span>AppID</span><input inputMode="numeric" value={config.appId ?? ""}
        onChange={(event) => setConfig({ ...config, appId: event.target.value })} disabled={busy} /></label>
      <label className="engine-field"><span>SecretId</span><input value={config.secretId ?? ""}
        onChange={(event) => setConfig({ ...config, secretId: event.target.value })} disabled={busy} /></label>
    </>}
    <label className="engine-field"><span>{doubao ? "API Key" : "SecretKey"}</span>
      <input type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)}
        placeholder={hasKey ? "••••••••••••" : "填写服务商提供的密钥"} disabled={busy} /></label>
    {doubao && <div className="speech-tos">
      <div className="engine-head"><strong>火山 TOS 临时存储</strong><span>{hasStorage ? "已配置" : "未配置"}</span></div>
      {fields.map(([field, label, placeholder]) => <label className="engine-field" key={field}>
        <span>{label}</span><input value={storage[field]} placeholder={placeholder}
          onChange={(event) => setStorage({ ...storage, [field]: event.target.value })} disabled={busy} />
      </label>)}
      <label className="engine-field"><span>Secret Access Key</span>
        <input type="password" autoComplete="off" value={bucketKey} onChange={(event) => setBucketKey(event.target.value)}
          placeholder={hasStorage ? "••••••••••••" : ""} disabled={busy} /></label>
    </div>}
    <div className="engine-actions">
      {captionSetup && <button type="button" className="btn-ghost" onClick={cancel} disabled={busy}>稍后</button>}
      {!captionSetup && <button type="button" className="btn-ghost" onClick={() => void run("test")} disabled={checking || busy || !ready || (doubao && uploadsEnabled && !connected)}>测试连接</button>}
      <button type="button" className="btn-primary" onClick={() => void run("save")}
        disabled={checking || busy || !ready || (connected && active === provider && !edited && !doubao && !captionSetup)}>
        {doubao && !uploadsEnabled ? "保存配置" : captionSetup ? "保存并开启字幕" : connected && active === provider && !edited ? "已保存 · 正在使用" : "保存并使用"}
      </button>
      {connected && <button type="button" className="speech-disconnect" onClick={() => void run("disconnect")} disabled={busy}>断开连接</button>}
    </div>
    <p className="engine-note">{doubao ? "启用后，录音会临时上传到你的私有桶，处理结束后清理临时文件。" + (uploadsEnabled ? "" : "目前暂存上传停用。") :
      "测试使用内置短音频。录完转写与实时字幕共用凭据，两项能力分别验证。"}</p>
    {!doubao && !captionSetup && <div className="speech-checks" role="status">
      <span>录完转写 · {flashStatus}</span><span>实时字幕 · {liveStatus}</span>
    </div>}
    {message && <p className="engine-note" role="status">{message}</p>}
  </div>;
}
