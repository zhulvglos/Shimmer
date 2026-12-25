import { useEffect, useRef, useState } from "react";
import {
  enable as enableAutostart,
  disable as disableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";
import {
  Chevron,
  FigIcon,
  deviceLabel,
} from "./App";
import type { AiProfile, AiProfilesState, DeviceOpt, OnlineEngine } from "./App";
import { DOUBAO_ASR_DEFAULTS } from "./App";
import { SpeechConnection, speechName } from "./RecordingStorage";
import { invoke } from "@tauri-apps/api/core";
import { comboOf, shortcutFor, type GlobalShortcut } from "./shortcuts";
import { globalCaptureEvent } from "./useGlobalShortcuts";
import { lockPersonal, personalUnlocked, tryUnlock } from "./personal";
import { open } from "@tauri-apps/plugin-dialog";
import { ModelConnection } from "./ModelConnection";
import { DEFAULT_RECORDINGS, type SavedRecording } from "./recordings";

const THEMES: { id: string; label: string }[] = [
  { id: "warm_apricot", label: "暖杏色" },
  { id: "mint_morning", label: "薄荷晨露" },
  { id: "new_leaf", label: "青芽" },
  { id: "coral", label: "珊瑚" },
  { id: "lilac_mist", label: "丁香雾" },
  { id: "starlit_purple_blue", label: "星暮紫蓝" },
];

const FONT_SIZES: { id: string; label: string }[] = [
  { id: "small", label: "小" },
  { id: "standard", label: "标准" },
  { id: "large", label: "大" },
];

const SPEAKER_OPTIONS: DeviceOpt[] = [
  { id: "default", label: "系统默认" },
  { id: "spk-realtek", label: "扬声器 (Realtek(R) Audio)" },
  { id: "bt-spk", label: "蓝牙耳机 (AirPods Pro)" },
  { id: "hdmi-spk", label: "显示器音箱 (HDMI)" },
  { id: "todesk-spk", label: "扬声器 (ToDesk Virtual Audio)", virtual: true },
];

const SHORTCUT_ROWS: { group: string; id: string; title: string; desc: string }[] = [
  { group: "全局", id: "rec-toggle", title: "录音 开始 / 暂停 / 继续", desc: "按一下循环切换状态" },
  { group: "全局", id: "rec-stop", title: "录音停止", desc: "结束录音并保存" },
  { group: "全局", id: "new-memo", title: "新建便签", desc: "在任何界面新建便签" },
  { group: "全局", id: "new-note", title: "新建笔记", desc: "在任何界面新建笔记" },
  { group: "全局", id: "search", title: "全局搜索", desc: "搜索便签与笔记全文" },
  { group: "全局", id: "popup", title: "界面弹出 / 收回", desc: "靠边隐藏时弹出固定，再按收回" },
  { group: "全局", id: "minimize", title: "最小化", desc: "把窗口最小化" },
  { group: "应用内", id: "undo", title: "撤销", desc: "撤销上一步操作" },
  { group: "应用内", id: "redo", title: "重做", desc: "恢复上一步撤销" },
  { group: "应用内", id: "newline", title: "换行", desc: "便签与笔记里换行" },
  { group: "应用内", id: "save-note", title: "保存笔记", desc: "保存当前笔记" },
  { group: "应用内", id: "tab-memos", title: "切换顶栏 · 便签", desc: "切换到便签页" },
  { group: "应用内", id: "tab-notes", title: "切换顶栏 · 笔记", desc: "切换到笔记页" },
  { group: "应用内", id: "tab-recording", title: "切换顶栏 · 录音", desc: "切换到录音页" },
  { group: "应用内", id: "tab-news", title: "切换顶栏 · 新闻", desc: "切换到新闻页" },
];

function SetRow({
  panel,
  icon,
  title,
  sub,
  value,
  expanded,
  onToggle,
  children,
}: {
  panel: string;
  icon: string;
  title: string;
  sub: string;
  value?: string;
  expanded: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="set-row-wrap" data-panel={panel}>
      <button type="button" className="set-row" aria-expanded={expanded} onClick={onToggle}>
        <span className="set-icon">
          <FigIcon name={icon} />
        </span>
        <span className="set-texts">
          <span className="set-title">{title}</span>
          <span className="set-sub">{sub}</span>
        </span>
        {value ? <span className="set-value">{value}</span> : null}
        <span className={`set-chevron${expanded ? " open" : ""}`}>
          <Chevron dir="right" />
        </span>
      </button>
      {expanded && children ? <div className="set-detail">{children}</div> : null}
    </div>
  );
}

const REVIEW_OPTIONS = [
  { id: "weekly", label: "每周" },
  { id: "monthly", label: "每月" },
  { id: "quarterly", label: "每季度" },
];

function PersonalToggle({ showToast }: { showToast: (text: string, ms?: number) => void }) {
  const [unlocked, setUnlocked] = useState(personalUnlocked);
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const notify = () => window.dispatchEvent(new Event("shimmer-personal"));
  return (
    <div className="set-row-wrap personal-setting">
      <div className="set-row">
        <span className="set-icon"><FigIcon name="settings-summary" /></span>
        <span className="set-texts">
          <span className="set-title">个人功能</span>
          <span className="set-sub">应用热榜与社交热点榜</span>
        </span>
        <button type="button" role="switch" aria-checked={unlocked} aria-label="个人功能"
          className="set-switch"
          onClick={() => {
            if (unlocked) { lockPersonal(); setUnlocked(false); notify(); }
            else { dialog.current?.showModal(); input.current?.focus(); }
          }} />
      </div>
      <dialog ref={dialog} className="modal-box personal-dialog" aria-labelledby="personal-dialog-title"
        aria-describedby="personal-dialog-description"
        onCancel={(event) => { if (pending.current) event.preventDefault(); }}
        onClose={() => { setPass(""); setError(""); }}>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <h2 className="confirm-title" id="personal-dialog-title">开启个人功能</h2>
          <p className="confirm-text" id="personal-dialog-description">输入口令后，新闻页将显示应用热榜和社交热点榜。</p>
          <input ref={input} className="boot-input modal-input" type="password" value={pass} placeholder="输入口令"
            aria-label="个人功能口令" aria-invalid={!!error} aria-describedby={error ? "personal-dialog-error" : undefined}
            autoComplete="off" readOnly={busy}
            onChange={(event) => { setPass(event.target.value); setError(""); }} />
          {error && <p role="alert" id="personal-dialog-error" className="personal-dialog-error">{error}</p>}
          <div className="modal-actions">
            <button className="btn-ghost" type="button" disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
            <button className="btn-primary" type="submit" disabled={busy || !pass.trim()}>{busy ? "验证中…" : "开启"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
  async function submit() {
    if (pending.current || !pass.trim()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!await tryUnlock(pass)) {
        setError("口令不正确，请重试。");
        input.current?.focus();
        input.current?.select();
        return;
      }
      setUnlocked(true);
      dialog.current?.close();
      notify();
      showToast("个人功能已打开");
    } catch {
      setError("暂时无法验证口令，请重试。");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
}

export function SettingsPage({
  theme,
  onTheme,
  fontSize,
  onFontSize,
  reviewFreq,
  onReviewFreq,
  shortcuts,
  shortcutIssues,
  onShortcut,
  asrProvider,
  tencentAsr,
  speechSetup,
  recordingFolder,
  testRecordings,
  onSaveSpeech,
  aiScope,
  aiState,
  onAiState,
  mic,
  onMic,
  microphones,
  speaker,
  onSpeaker,
  recFolder,
  onRecFolder,
  showToast,
  backupBusy,
  onExport,
  onBackup,
  onRestore,
}: {
  theme: string;
  onTheme: (id: string) => void;
  fontSize: string;
  onFontSize: (id: string) => void;
  reviewFreq: string;
  onReviewFreq: (v: string) => void;
  shortcuts: Record<string, string>;
  shortcutIssues: Partial<Record<GlobalShortcut, string>>;
  onShortcut: (id: string, combo: string) => Promise<string | undefined>;
  asrProvider: "tencent-flash" | "doubao-standard";
  tencentAsr: OnlineEngine;
  speechSetup?: "tencent-flash" | "doubao-standard";
  recordingFolder: string | null;
  testRecordings: SavedRecording[];
  onSaveSpeech: (config: OnlineEngine, activate: boolean) => void;
  aiScope?: string;
  aiState: AiProfilesState;
  onAiState: (v: AiProfilesState) => void;
  mic: string;
  onMic: (v: string) => void;
  microphones: DeviceOpt[];
  speaker: string;
  onSpeaker: (v: string) => void;
  recFolder: string;
  onRecFolder: (v: string) => void;
  showToast: (text: string, ms?: number) => void;
  backupBusy: boolean;
  onExport: (kind?: "memos" | "notes") => void;
  onBackup: () => void;
  onRestore: () => void;
}) {
  const [expanded, setExpanded] = useState<string[]>(() => speechSetup ? ["transcription"] : []);
  const [draftProvider, setDraftProvider] = useState(speechSetup ?? asrProvider);
  const [speechConnected, setSpeechConnected] = useState<boolean | null>(null);
  const [speechRevision, refreshSpeech] = useState(0);
  useEffect(() => {
    let live = true;
    setSpeechConnected(null);
    const scope = tencentAsr.scope;
    if (scope) {
      const doubao = asrProvider === "doubao-standard";
      void Promise.all([
        invoke<boolean>("has_model_key", { engine: doubao ? "asr-doubao" : "asr-tencent", scope }),
        doubao ? invoke<{ settings: unknown }>("read_recording_storage", { scope }) : null,
      ]).then(([key, storage]) => {
        if (live) setSpeechConnected(key && (doubao ? !!storage?.settings : !!(tencentAsr.appId && tencentAsr.secretId)));
      }).catch(() => { if (live) setSpeechConnected(false); });
    } else setSpeechConnected(false);
    return () => { live = false; };
  }, [asrProvider, speechRevision, tencentAsr.scope, tencentAsr.appId, tencentAsr.secretId]);
  const activeAi = aiState.profiles.find((profile) => profile.id === aiState.activeId) ?? aiState.profiles[0];
  const [aiKeys, setAiKeys] = useState<Record<string, boolean>>({});
  const [aiChecking, setAiChecking] = useState(!!aiScope);
  useEffect(() => {
    if (!aiScope) return;
    let live = true;
    void Promise.all(aiState.profiles.map(async (profile) => {
      const exists = await invoke<boolean>("has_model_key", { engine: profile.credential, scope: aiScope }).catch(() => false);
      return [profile.id, exists] as const;
    })).then((results) => {
      if (!live) return;
      setAiKeys((current) => ({ ...Object.fromEntries(results), ...current }));
      setAiChecking(false);
    });
    return () => { live = false; };
  }, [aiScope]);
  const aiConfigured = (profile: AiProfile) => !!(profile.apiUrl.trim() && profile.modelId.trim() && aiKeys[profile.id]);
  const aiLabel = (profile: AiProfile) => profile.name.trim() ||
    (profile.id === "doubao" ? "火山豆包" : profile.id === "hunyuan" ? "腾讯混元" : "自定义模型");
  const activeAiConnected = aiConfigured(activeAi);
  const updateAiProfile = (changes: Partial<AiProfile>) => onAiState({
    ...aiState,
    profiles: aiState.profiles.map((profile) => profile.id === activeAi.id ? { ...profile, ...changes } : profile),
  });
  useEffect(() => {
    if (speechSetup) {
      setDraftProvider(speechSetup);
      setExpanded((panels) => panels.includes("transcription") ? panels : [...panels, "transcription"]);
      const frame = requestAnimationFrame(() => document.querySelector('[data-panel="transcription"]')?.scrollIntoView({ block: "start" }));
      return () => cancelAnimationFrame(frame);
    }
  }, [speechSetup]);
  const providerChoice = useRef(0);
  const chooseProvider = (provider: typeof asrProvider) => {
    const selection = ++providerChoice.current;
    setDraftProvider(provider);
    if (!tencentAsr.scope) return;
    void (async () => {
      if (provider === "tencent-flash") {
        // Selecting Tencent is a manual switch away from billable Doubao use,
        // even if Tencent still needs configuring in the form below.
        if (selection === providerChoice.current) onSaveSpeech(tencentAsr, true);
      } else {
        const [hasKey, storage] = await Promise.all([
          invoke<boolean>("has_model_key", { engine: "asr-doubao", scope: tencentAsr.scope }),
          invoke<{ settings: unknown; enabled: boolean }>("read_recording_storage", { scope: tencentAsr.scope }),
        ]);
        if (hasKey && storage.settings && storage.enabled && selection === providerChoice.current) onSaveSpeech({ ...DOUBAO_ASR_DEFAULTS, scope: tencentAsr.scope }, true);
      }
    })().catch(() => showToast("暂时无法读取语音服务配置"));
  };
  const [capturing, setCapturing] = useState<string | null>(null);
  const [shortcutError, setShortcutError] = useState("");
  const changingShortcut = useRef(false);
  const [savingShortcut, setSavingShortcut] = useState(false);

  /* 开机自启动：默认关；打开设置时读一次当前状态，开关切换时调插件启用/禁用。 */
  const [autostart, setAutostart] = useState(false);
  useEffect(() => {
    isAutostartEnabled().then(setAutostart).catch(() => {});
  }, []);
  const toggleAutostart = async () => {
    const next = !autostart;
    try {
      if (next) await enableAutostart();
      else await disableAutostart();
      setAutostart(next);
    } catch {
      // 切换失败不改状态
    }
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chosenFile, setChosenFile] = useState("");
  const [importTarget, setImportTarget] = useState<"memos" | "notes">("memos");
  const [modelInfo, setModelInfo] = useState("");
  const [modelFile, setModelFile] = useState(() => localStorage.getItem("shimmer.localModelFile") || "");
  const pickModel = async () => {
    try {
      const path = await open({ title: "选择 Whisper large-v3 模型", filters: [{ name: "Whisper 模型", extensions: ["bin"] }] });
      if (typeof path !== "string") return;
      await invoke("check_local_model_file", { path });
      localStorage.setItem("shimmer.localModelFile", path);
      setModelFile(path);
      setModelInfo("已记录模型文件位置");
    } catch (error) { setModelInfo(typeof error === "string" ? error : "无法选择模型文件"); }
  };

  const toggle = (id: string) => setExpanded((cur) => cur.includes(id) ? cur.filter((entry) => entry !== id) : [...cur, id]);

  useEffect(() => {
    if (!capturing) return;
    const apply = async (combo: string) => {
      if (changingShortcut.current) return;
      changingShortcut.current = true;
      setSavingShortcut(true);
      setShortcutError("");
      try {
        const error = await onShortcut(capturing, combo);
        if (error) setShortcutError(error);
        else setCapturing(null);
      } catch {
        setShortcutError("无法保存这个快捷键，请重试");
      } finally {
        changingShortcut.current = false;
        setSavingShortcut(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        if (!changingShortcut.current) { setCapturing(null); setShortcutError(""); }
      } else if (!event.isComposing && !event.repeat) {
        const combo = comboOf(event);
        if (combo) void apply(combo);
      }
    };
    const onGlobal = (event: Event) => {
      event.preventDefault();
      void apply((event as CustomEvent<string>).detail);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(globalCaptureEvent, onGlobal);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(globalCaptureEvent, onGlobal);
    };
  }, [capturing, onShortcut]);

  const reviewLabel = REVIEW_OPTIONS.find((o) => o.id === reviewFreq)?.label ?? "每周";
  const themeLabel = THEMES.find((t) => t.id === theme)?.label ?? "";
  const fontLabel = FONT_SIZES.find((f) => f.id === fontSize)?.label ?? "";

  return (
    <div className="settings-page">
      <div className="settings-body">
        <div className="set-group-title">通用</div>

        <SetRow
          icon="settings-review"
          title="回顾推送频率"
          sub="定期回看旧便签"
          value={reviewLabel}
          panel="review" expanded={expanded.includes("review")}
          onToggle={() => toggle("review")}
        >
          <div className="font-options">
            {REVIEW_OPTIONS.map((option) => <button type="button" key={option.id} aria-pressed={reviewFreq === option.id}
              className={reviewFreq === option.id ? "active" : ""} onClick={() => onReviewFreq(option.id)}>{option.label}</button>)}
          </div>
        </SetRow>

        <SetRow
          icon="settings-theme"
          title="外观主题"
          sub="6 套配色 · 点开切换"
          value={themeLabel}
          panel="theme" expanded={expanded.includes("theme")}
          onToggle={() => toggle("theme")}
        >
          <div className="theme-list">
            {THEMES.map((t) => (
              <button
                type="button"
                key={t.id}
                className={`theme-option${theme === t.id ? " selected" : ""}`}
                onClick={() => onTheme(t.id)}
              >
                <span className="theme-swatch" data-theme-swatch={t.id} />
                <span className="theme-label">{t.label}</span>
                <span className="theme-code">{t.id === "starlit_purple_blue" ? "star_dusk" : t.id}</span>
                <span className="theme-check" aria-hidden="true">{theme === t.id ? "✓" : ""}</span>
              </button>
            ))}
          </div>
        </SetRow>

        <SetRow
          icon="settings-fontsize"
          title="字号"
          sub="小 / 标准 / 大 三档"
          value={fontLabel}
          panel="fontsize" expanded={expanded.includes("fontsize")}
          onToggle={() => toggle("fontsize")}
        >
          <div className="font-options">
            {FONT_SIZES.map((f) => (
              <button
                key={f.id}
                type="button"
                className={fontSize === f.id ? "active" : ""}
                onClick={() => onFontSize(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </SetRow>

        <SetRow
          icon="settings-shortcuts"
          title="快捷指令"
          sub="全局 + 应用内 · 点开可改键"
          panel="shortcuts" expanded={expanded.includes("shortcuts")}
          onToggle={() => toggle("shortcuts")}
        >
          {(["全局", "应用内"] as const).map((g) => (
            <div key={g} className="shortcut-group">
              <div className="shortcut-group-title">
                {g === "全局" ? "全局 · 闪念在后台 / 靠边隐藏时也能用" : "应用内 · 闪念打开时用"}
              </div>
              {SHORTCUT_ROWS.filter((r) => r.group === g).map((r) => (
                <div className="shortcut-row" key={r.id}>
                  <span className="shortcut-desc"><strong>{r.title}</strong><small>{r.desc}</small>
                    {shortcutIssues[r.id as GlobalShortcut] && <small className="shortcut-error">未启用 · {shortcutIssues[r.id as GlobalShortcut]}</small>}
                  </span>
                  <button
                    type="button"
                    className={`key-chip${capturing === r.id ? " capturing" : ""}`}
                    disabled={savingShortcut}
                    onClick={() => { setCapturing(r.id); setShortcutError(""); }}
                  >
                    {capturing === r.id ? "按新按键…" : shortcutFor(r.id, shortcuts)}
                  </button>
                </div>
              ))}
            </div>
          ))}
          {shortcutError && <p className="engine-note shortcut-error" role="alert">{shortcutError}</p>}
          <p className="engine-note">点按键改键，Esc 取消。</p>
        </SetRow>

        <div className="set-row-wrap">
          <div className="set-row">
            <span className="set-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2" />
              </svg>
            </span>
            <span className="set-texts">
              <span className="set-title">开机自启动</span>
              <span className="set-sub">开机时自动打开闪念</span>
            </span>
            <button
              type="button"
              className="set-switch"
              role="switch"
              aria-checked={autostart}
              aria-label="开机自启动"
              onClick={toggleAutostart}
            />
          </div>
        </div>

        <div className="set-group-title set-group-title--files">文件</div>

        <SetRow
          icon="settings-export"
          title="导出数据"
          sub="选范围 · 导出为 Markdown"
          panel="export" expanded={expanded.includes("export")}
          onToggle={() => toggle("export")}
        >
          <div className="font-options">
            {["全部内容", "仅便签", "仅笔记"].map((scope) => <button type="button" key={scope}
              disabled={backupBusy} onClick={() => onExport(scope === "仅便签" ? "memos" : scope === "仅笔记" ? "notes" : undefined)}>{scope}</button>)}
          </div>
          <p className="engine-note">一起导出合成一个文件。</p>
          <button type="button" className="btn-ghost import-pick" disabled={backupBusy} onClick={onBackup}>备份完整数据</button>
        </SetRow>

        <SetRow
          icon="settings-import"
          title="导入数据"
          sub="选文件 · 选导入到便签或笔记"
          panel="import" expanded={expanded.includes("import")}
          onToggle={() => toggle("import")}
        >
          <input
            type="file"
            ref={fileInputRef}
            hidden
            accept=".md,.txt,.docx"
            onChange={(e) => setChosenFile(e.target.files?.[0]?.name ?? "")}
          />
          <button type="button" className="btn-ghost import-pick" onClick={() => fileInputRef.current?.click()}>
            选择文件
          </button>
          {chosenFile ? <div className="import-file-name">{chosenFile}</div> : null}
          <div className="import-target">
            <span>导入到</span>
            <button
              type="button"
              className={importTarget === "memos" ? "active" : ""}
              onClick={() => setImportTarget("memos")}
            >
              便签
            </button>
            <button
              type="button"
              className={importTarget === "notes" ? "active" : ""}
              onClick={() => setImportTarget("notes")}
            >
              笔记
            </button>
          </div>
          <button
            type="button"
            className="btn-primary import-confirm"
            disabled={!chosenFile}
            onClick={() => {
              if (!chosenFile) {
                showToast("请先选择文件");
                return;
              }
              showToast("导入功能在 P6 接入");
            }}
          >
            确认合并导入
          </button>
          <button type="button" className="btn-ghost import-pick" disabled={backupBusy} onClick={onRestore}>从备份恢复</button>
        </SetRow>

        <SetRow
          icon="settings-recording-folder"
          title="录音文件位置"
          sub={recFolder}
          panel="recFolder" expanded={expanded.includes("recFolder")}
          onToggle={() => toggle("recFolder")}
        >
          <p className="recfolder-current">当前路径<strong>{recFolder}</strong></p>
          <div className="recfolder-actions">
            <button className="btn-ghost" type="button" onClick={() => void open({ directory: true, title: "选择录音文件夹" })
              .then((path) => { if (typeof path === "string") onRecFolder(path); })
              .catch(() => showToast("无法打开文件夹选择器"))}>更改文件夹</button>
            <button className="btn-ghost" type="button" onClick={() => onRecFolder(DEFAULT_RECORDINGS)}>恢复默认</button>
          </div>
          <p className="engine-note">新录音存到这里。</p>
        </SetRow>

        <div className="set-group-title set-group-title--recording">录音</div>

        <SetRow
          icon="settings-transcription"
          title="转写引擎"
          sub="选引擎 · 填凭据"
          value={speechConnected ? speechName(asrProvider) : speechConnected === null ? "正在读取…" : "未连接"}
          panel="transcription" expanded={expanded.includes("transcription")}
          onToggle={() => toggle("transcription")}
        >
          <SpeechConnection key={draftProvider} provider={draftProvider} active={asrProvider} tencent={tencentAsr}
            folder={recordingFolder} recordings={testRecordings} select={chooseProvider} saved={onSaveSpeech} onConnectionChanged={() => refreshSpeech((value) => value + 1)} />
          <div className="engine-card">
            <div className="engine-head"><span className="engine-title">本地语音识别</span></div>
            <p className="engine-note">Whisper large-v3 · ggml-large-v3.bin · 约 3.1 GB。</p>
            <p className="engine-note recording-text">{modelFile ? `已记录模型位置：${modelFile}` : "未配置模型文件"}</p>
            <p className="engine-note">当前版本使用在线引擎转写，本地模型配置可提前保存。</p>
            <div className="engine-actions">
              <button type="button" className="btn-ghost" onClick={() => void invoke("open_model_download")
                .catch((error) => setModelInfo(typeof error === "string" ? error : "无法打开阿里云模型下载页"))}>下载离线模型</button>
              <button type="button" className="btn-ghost" onClick={() => void pickModel()}>选择模型文件</button>
            </div>
            {modelInfo && <p className="engine-note" role="status">{modelInfo}</p>}
          </div>
        </SetRow>

        <SetRow icon="settings-summary" title="AI 引擎" sub="在线大模型 · 纪要 / 摘要"
          value={activeAiConnected ? aiLabel(activeAi) : aiChecking ? "正在读取…" : "未连接"}
          panel="summary" expanded={expanded.includes("summary")} onToggle={() => toggle("summary")}>
          <div className="speech-settings">
            <div className="engine-head">
              <strong>大模型</strong>
              <span className="engine-badge">{activeAiConnected ? "已连接" : "未连接"}</span>
            </div>
            <select aria-label="大模型" className="device-select speech-select" value={activeAi.id} disabled={!aiScope}
              onChange={(e) => onAiState({ ...aiState, activeId: e.target.value })}>
              {aiState.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>{aiLabel(profile)}{aiConfigured(profile) ? " · 已连接" : " · 未连接"}</option>
              ))}
            </select>
            {!activeAiConnected && activeAi.id !== "custom" && <p className="speech-account-help">
              还没有{activeAi.id === "doubao" ? "火山引擎" : "腾讯云"}账号？ <a href={activeAi.id === "doubao" ? "https://console.volcengine.com/ark" : "https://console.cloud.tencent.com/tokenhub"}
                onClick={(event) => { event.preventDefault(); void invoke("open_external_url", { url: activeAi.id === "doubao" ? "https://console.volcengine.com/ark" : "https://console.cloud.tencent.com/tokenhub" }).catch(() => {}); }}>去注册并开通大模型 ›</a>
              <small>开通后在控制台获取 API 地址、模型 ID 和 API Key，填到下面</small>
            </p>}
            <label className="engine-field">
              <span>名称</span>
              <input type="text" disabled={!aiScope} value={activeAi.name}
                onChange={(e) => updateAiProfile({ name: e.target.value })} />
            </label>
            <label className="engine-field">
              <span>API 地址</span>
              <input type="text" placeholder="在此填入接口地址" disabled={!aiScope} value={activeAi.apiUrl}
                onChange={(e) => updateAiProfile({ apiUrl: e.target.value })} />
            </label>
            <label className="engine-field">
              <span>模型 ID</span>
              <input type="text" disabled={!aiScope} value={activeAi.modelId}
                onChange={(e) => updateAiProfile({ modelId: e.target.value })} />
            </label>
            <ModelConnection key={activeAi.id}
              config={{ apiUrl: activeAi.apiUrl, modelId: activeAi.modelId, credential: activeAi.credential, scope: aiScope }}
              onSaved={(saved) => setAiKeys((keys) => ({ ...keys, [activeAi.id]: saved }))} />
            <p className="engine-note">测试使用内置文字。生成纪要、摘要或推荐标签时会向当前模型发送正文。</p>
          </div>
        </SetRow>

        <div className="set-row-wrap">
          <div className="set-row">
            <span className="set-icon"><FigIcon name="settings-mic" /></span>
            <span className="set-texts">
              <label className="set-title" htmlFor="settings-mic">麦克风</label>
              <span className="set-sub">录音用哪个</span>
            </span>
            <select
              id="settings-mic"
              className="device-select"
              value={microphones.some((device) => device.id === mic) ? mic : "default"}
              onChange={(e) => {
                onMic(e.target.value);
                showToast(`麦克风：${deviceLabel(microphones, e.target.value)}`);
              }}
            >
              {microphones.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.virtual ? `${o.label}（虚拟）` : o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="set-row-wrap">
          <div className="set-row">
            <span className="set-icon"><FigIcon name="settings-speaker" /></span>
            <span className="set-texts">
              <label className="set-title" htmlFor="settings-speaker">播放设备</label>
              <span className="set-sub">扬声器 / 耳机</span>
            </span>
            <select
              id="settings-speaker"
              className="device-select"
              value={speaker}
              onChange={(e) => onSpeaker(e.target.value)}
            >
              {SPEAKER_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.virtual ? `${o.label}（虚拟）` : o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="set-group-title set-group-title--news">新闻</div>
        <PersonalToggle showToast={showToast} />
      </div>
    </div>
  );
}
