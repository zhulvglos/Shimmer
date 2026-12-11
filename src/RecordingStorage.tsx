import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { DOUBAO_ASR_DEFAULTS, type OnlineEngine } from "./App";
import { audioBase64, readRecordingAudio, recordingWav } from "./recordingAudio";
import { audioError, modelRequest, recordingDuration, type SavedRecording } from "./recordings";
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

export function SpeechConnection({ provider, active, tencent, captionSetup, select, saved, cancel, folder, recordings = [] }: {
  provider: SpeechProvider;
  active: SpeechProvider;
  tencent: OnlineEngine;
  captionSetup?: boolean;
  folder?: string | null;
  recordings?: SavedRecording[];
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
  const [enabled, setEnabled] = useState(false);
  const [savedAccessKey, setSavedAccessKey] = useState("");
  const [savedStorage, setSavedStorage] = useState<TosSettings | null>(null);
  const [testRecordingId, setTestRecordingId] = useState("");
  const [testMessage, setTestMessage] = useState("");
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
          doubao ? invoke<{ settings: TosSettings | null; enabled: boolean }>("read_recording_storage", { scope }) : null,
        ]);
        if (!live) return;
        setHasKey(key);
        setEnabled(!!tosState?.enabled);
        const tos = tosState?.settings;
        if (tos) {
          setStorage(tos);
          setSavedStorage(tos);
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

  const testRecordings = recordings.filter((item) => !item.deleted);
  useEffect(() => {
    if (doubao && testRecordings.length && !testRecordings.some((item) => item.id === testRecordingId)) {
      setTestRecordingId(testRecordings[0].id);
    }
  }, [doubao, testRecordings, testRecordingId]);

  const currentConfig = doubao ? { ...DOUBAO_ASR_DEFAULTS, scope } : { ...config,
    appId: config.appId?.trim(), secretId: config.secretId?.trim() };
  const ready = !!scope && !!(hasKey || secret.trim()) && (doubao
    ? fields.every(([field]) => storage[field].trim()) && (bucketKey.trim() || hasStorage && storage.accessKey.trim() === savedAccessKey)
    : /^\d+$/.test(currentConfig.appId ?? "") && /^[a-z0-9]+$/i.test(currentConfig.secretId ?? ""));
  const edited = doubao ? !!(secret.trim() || bucketKey.trim() || !savedStorage ||
    fields.some(([field]) => storage[field].trim() !== savedStorage[field])) :
    !!secret.trim() || currentConfig.appId !== (tencent.appId ?? "") || currentConfig.secretId !== (tencent.secretId ?? "");

  const saveDoubaoConfig = async () => {
    const region = storage.region.trim();
    if (!/^cn-[a-z0-9-]+$/.test(region)) throw new Error("请填写 TOS 中国大陆区域 ID，如 cn-beijing");
    if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(storage.bucket.trim())) throw new Error("请填写有效的 TOS 私有桶名");
    const settings = { bucket: storage.bucket.trim(), region, accessKey: storage.accessKey.trim(),
      endpoint: `https://tos-s3-${region}.volces.com`, virtualHost: true };
    let refreshedEnabled = enabled;
    try {
      await invoke("save_recording_storage", { settings, secret: bucketKey, scope });
      if (secret.trim()) await invoke("set_model_key", { engine, scope, secret });
    } finally {
      // Even if a later step fails, reflect the backend's actual enabled and
      // saved-destination state instead of leaving a stale "enabled" UI.
      try {
        const state = await invoke<{ settings: TosSettings | null; enabled: boolean }>("read_recording_storage", { scope });
        refreshedEnabled = !!state.enabled;
        setEnabled(refreshedEnabled);
        setHasStorage(!!state.settings);
        setSavedStorage(state.settings);
        setSavedAccessKey(state.settings?.accessKey ?? "");
      } catch { /* keep the original save error, if any */ }
    }
    setHasKey(true);
    setSecret("");
    setBucketKey("");
    return refreshedEnabled;
  };

  const run = async (action: "test" | "save" | "disconnect" | "enable" | "disable" | "useDoubao") => {
    setBusy(true);
    setMessage("");
    try {
      if (action === "disconnect") {
        if (doubao) {
          const failures: string[] = [];
          try { await invoke("save_recording_storage", { settings: null, scope }); }
          catch (error) { failures.push(audioError(error, "删除 TOS 配置失败")); }
          try { await invoke("set_model_key", { engine, scope, secret: "" }); }
          catch (error) { failures.push(audioError(error, "删除豆包 API Key 失败")); }
          const [key, state] = await Promise.all([
            invoke<boolean>("has_model_key", { engine, scope }).catch(() => hasKey),
            invoke<{ settings: TosSettings | null; enabled: boolean }>("read_recording_storage", { scope })
              .catch(() => ({ settings: savedStorage, enabled })),
          ]);
          setHasKey(key);
          setHasStorage(!!state.settings);
          setEnabled(!!state.enabled);
          setSavedStorage(state.settings);
          setSavedAccessKey(state.settings?.accessKey ?? "");
          if (!state.settings) { setStorage(emptyTos); setBucketKey(""); }
          if (active === "doubao-standard" && (!key || !state.settings || !state.enabled)) saved(tencent, true);
          if (failures.length) throw new Error(failures.join("；"));
        } else {
          await invoke("set_model_key", { engine, scope, secret: "" });
          setHasKey(false);
        }
        setSecret("");
        setFlashStatus("待验证");
        setLiveStatus("待验证");
        setMessage("已断开此语音服务");
      } else if (action === "test") {
        if (doubao) {
          setTestMessage("");
          if (edited) {
            setTestMessage("配置有未保存的修改，请先点「保存配置」，再测试连接。");
            return;
          }
          if (!folder || !testRecordingId) {
            setTestMessage("请先选择一条已保存录音进行测试。");
            return;
          }
          const clip = await recordingWav(await readRecordingAudio(folder, testRecordingId), true, 15);
          const result = await invoke<string>("test_model_connection", {
            engine: "asr", config: modelRequest(currentConfig), wav: await audioBase64(clip),
          });
          setTestMessage(`测试成功（所选录音前 15 秒）：${result}`);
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
      } else if (action === "enable") {
        if (!ready) return;
        if (!/^cn-[a-z0-9-]+$/.test(storage.region.trim())) throw new Error("请填写 TOS 中国大陆区域 ID，如 cn-beijing");
        if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(storage.bucket.trim())) throw new Error("请填写有效的 TOS 私有桶名");
        if (!await confirm(
          "启用后，录音会临时上传到你的私有 TOS 桶，并调用豆包录音文件识别 2.0 标准版。TOS 桶配额和余量预警无法阻止超额计费，豆包识别与 TOS 用量都可能产生费用。确认启用并切换为当前引擎吗？",
          { title: "启用豆包正式转写？", okLabel: "启用并使用", cancelLabel: "取消" },
        )) return;
        if (edited || !connected) await saveDoubaoConfig();
        await invoke("set_recording_storage_enabled", { enabled: true, scope });
        setEnabled(true);
        saved(currentConfig, true);
        setMessage("豆包正式转写已启用。当前使用：豆包标准版 2.0");
      } else if (action === "disable") {
        await invoke("set_recording_storage_enabled", { enabled: false, scope });
        setEnabled(false);
        if (active === "doubao-standard") saved(tencent, true);
        setMessage(active === "doubao-standard"
          ? "豆包正式转写已停用。测试连接仍可单独使用，当前引擎已切回腾讯云极速版。"
          : "豆包正式转写已停用。测试连接仍可单独使用，当前引擎保持不变。");
      } else if (action === "useDoubao") {
        if (!enabled) return;
        saved(currentConfig, true);
        setMessage("当前使用：豆包标准版 2.0");
      } else {
        if (!ready) return;
        if (doubao) {
          const stillEnabled = await saveDoubaoConfig();
          if (stillEnabled) saved(currentConfig, true);
          else if (active === "doubao-standard") saved(tencent, true);
          setMessage(stillEnabled ? "配置已保存。当前使用：豆包标准版 2.0" :
            active === "doubao-standard"
              ? "配置已保存。豆包正式转写未启用，当前引擎已切回腾讯云极速版；可先用已保存录音测试连接。"
              : "配置已保存。豆包正式转写尚未启用，当前转写引擎保持不变；可先用已保存录音测试连接。");
          return;
        }
        if (secret.trim()) await invoke("set_model_key", { engine, scope, secret });
        setHasKey(true);
        setSecret("");
        setBucketKey("");
        saved(currentConfig, !captionSetup);
        setMessage("配置已保存");
      }
    } catch (error) {
      const text = audioError(error, "语音服务操作失败");
      if (action === "test" && doubao) setTestMessage(`测试失败：${text}`);
      else setMessage(text);
    }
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
    {!captionSetup && <p className="engine-note">{doubao && active === "doubao-standard" && !enabled && !checking
      ? "当前选择：豆包标准版 2.0（正式转写未启用）"
      : `当前使用：${speechName(active)}`}{provider !== active ? ` · 正在配置 ${speechName(provider)}` : ""}</p>}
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
    {doubao && !captionSetup && <div className="speech-tos">
      <div className="engine-head"><strong>连接测试</strong><span>与正式启用分开</span></div>
      <label className="engine-field"><span>测试录音</span>
        <select aria-label="选择测试录音" className="device-select" value={testRecordingId}
          onChange={(event) => setTestRecordingId(event.target.value)} disabled={busy || !testRecordings.length}>
          {!testRecordings.length && <option value="">暂无已保存录音</option>}
          {testRecordings.map((item) => <option key={item.id} value={item.id}>
            {(item.title || new Date(item.createdAt).toLocaleString("zh-CN"))} · {recordingDuration(item.duration)}
          </option>)}
        </select>
      </label>
      <p className="engine-note">点「测试连接」只取所选录音前 15 秒，上传到你的私有 TOS 桶后调用豆包识别，结束后删除临时文件。这一次测试可能产生计量费用；结果只显示在这里，不改原录音和已有转写。</p>
      {(testRecordings.find((item) => item.id === testRecordingId)?.duration ?? 0) > 30 * 60 * 1000 &&
        <p className="engine-note">所选录音较长，测试前需要先解码原录音，可能需要等待；只会上传前 15 秒。</p>}
      {testMessage && <p className="engine-note recording-text" role="status">{testMessage}</p>}
      <div className="engine-head"><strong>正式转写</strong><span>{enabled ? "已启用" : "未启用"}</span></div>
      <p className="engine-note">{enabled
        ? "豆包正式转写已启用。每次转写都会临时上传录音并调用豆包，豆包与 TOS 用量可能计费；可随时切回腾讯云或停用。"
        : "豆包正式转写未启用，普通录音不会走豆包。主动启用时需确认用量可能计费；TOS 桶配额和余量预警无法阻止超额计费。"}</p>
    </div>}
    <div className="engine-actions">
      {captionSetup && <button type="button" className="btn-ghost" onClick={cancel} disabled={busy}>稍后</button>}
      {!captionSetup && <button type="button" className="btn-ghost" onClick={() => void run("test")}
        disabled={checking || busy || !ready || (doubao && (!connected || edited || !folder || !testRecordingId))}>测试连接</button>}
      <button type="button" className="btn-primary" onClick={() => void run("save")}
        disabled={checking || busy || !ready || (connected && active === provider && !edited && !captionSetup)}>
        {doubao && !enabled ? "保存配置" : captionSetup ? "保存并开启字幕" : connected && active === provider && !edited ? "已保存 · 正在使用" : "保存并使用"}
      </button>
      {doubao && !captionSetup && !enabled && <button type="button" className="btn-primary" onClick={() => void run("enable")}
        disabled={checking || busy || !ready}>启用豆包正式转写</button>}
      {doubao && !captionSetup && enabled && active !== "doubao-standard" && <button type="button" className="btn-primary"
        onClick={() => void run("useDoubao")} disabled={checking || busy || !connected || edited}>使用豆包标准版 2.0</button>}
      {doubao && !captionSetup && active === "doubao-standard" && <button type="button" className="btn-ghost"
        onClick={() => { saved(tencent, true); select?.("tencent-flash"); }} disabled={busy}>切回腾讯云极速版</button>}
      {doubao && !captionSetup && enabled && <button type="button" className="btn-ghost" onClick={() => void run("disable")}
        disabled={busy}>停用豆包正式转写</button>}
      {(connected || (doubao && (hasKey || hasStorage))) && <button type="button" className="speech-disconnect" onClick={() => void run("disconnect")} disabled={busy}>断开连接</button>}
    </div>
    <p className="engine-note">{doubao ? "正式启用后，录音会临时上传到你的私有桶，处理结束后清理临时文件。失败时会区分上传、识别和清理步骤，原录音保留。" :
      "测试使用内置短音频。录完转写与实时字幕共用凭据，两项能力分别验证。"}</p>
    {!doubao && !captionSetup && <div className="speech-checks" role="status">
      <span>录完转写 · {flashStatus}</span><span>实时字幕 · {liveStatus}</span>
    </div>}
    {message && <p className="engine-note" role="status">{message}</p>}
  </div>;
}
