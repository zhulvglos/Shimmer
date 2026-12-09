import { useEffect, useRef, useState } from "react";
import {
  enable as enableAutostart,
  disable as disableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";
import {
  Chevron,
  FigIcon,
  MIC_OPTIONS,
  SHORTCUT_DEFAULTS,
  comboOf,
  deviceLabel,
} from "./App";
import type { DeviceOpt, OnlineEngine } from "./App";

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
  { group: "应用内", id: "redo", title: "重做", desc: "或 Ctrl+Shift+Z" },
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

export function SettingsPage({
  theme,
  onTheme,
  fontSize,
  onFontSize,
  reviewFreq,
  onReviewFreq,
  shortcuts,
  onShortcut,
  engineDefault,
  onEngineDefault,
  onlineAsr,
  onOnlineAsr,
  summary,
  onSummary,
  summaryDefault,
  onSummaryDefault,
  mic,
  onMic,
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
  onShortcut: (id: string, combo: string) => void;
  engineDefault: "online" | "local";
  onEngineDefault: (v: "online" | "local") => void;
  onlineAsr: OnlineEngine;
  onOnlineAsr: (v: OnlineEngine) => void;
  summary: OnlineEngine;
  onSummary: (v: OnlineEngine) => void;
  summaryDefault: boolean;
  onSummaryDefault: (v: boolean) => void;
  mic: string;
  onMic: (v: string) => void;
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
  const [expanded, setExpanded] = useState<string[]>([]);
  const [capturing, setCapturing] = useState<string | null>(null);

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
  const [editingFolder, setEditingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState(recFolder);

  const toggle = (id: string) => setExpanded((cur) => cur.includes(id) ? cur.filter((entry) => entry !== id) : [...cur, id]);

  /* 改键：点按键后捕获下一次按键组合，Esc 取消 */
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(null);
        return;
      }
      const combo = comboOf(e);
      if (combo) {
        onShortcut(capturing, combo);
        setCapturing(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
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
                  <span className="shortcut-desc"><strong>{r.title}</strong><small>{r.desc}</small></span>
                  <button
                    type="button"
                    className={`key-chip${capturing === r.id ? " capturing" : ""}`}
                    onClick={() => setCapturing(r.id)}
                  >
                    {capturing === r.id ? "按新按键…" : (shortcuts[r.id] ?? SHORTCUT_DEFAULTS[r.id])}
                  </button>
                </div>
              ))}
            </div>
          ))}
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
          {editingFolder ? (
            <div className="recfolder-edit">
              <input
                className="boot-input"
                type="text"
                value={folderDraft}
                onChange={(e) => setFolderDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const v = folderDraft.trim() || "数据文件夹 / recordings";
                  onRecFolder(v);
                  setEditingFolder(false);
                  showToast(`录音文件位置已改为${v}`);
                }}
              >
                确定
              </button>
            </div>
          ) : (
            <div className="recfolder-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setFolderDraft(recFolder);
                  setEditingFolder(true);
                }}
              >
                更改文件夹
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  onRecFolder("数据文件夹 / recordings");
                  showToast("录音文件位置已改为数据文件夹 / recordings");
                }}
              >
                恢复默认
              </button>
            </div>
          )}
          <p className="engine-note">新录音存到这里。</p>
        </SetRow>

        <div className="set-group-title set-group-title--recording">录音</div>

        <SetRow
          icon="settings-transcription"
          title="转写引擎"
          sub="在线 / 本地二选一 · 点开配置和测试"
          value={engineDefault === "local" ? "本地模型" : "在线模型"}
          panel="transcription" expanded={expanded.includes("transcription")}
          onToggle={() => toggle("transcription")}
        >
          <div className={`engine-card${engineDefault === "online" ? " selected" : ""}`}>
            <div className="engine-head">
              <span className="engine-title">在线语音识别</span>
              <span className="engine-badge">当前模型：{onlineAsr.modelId}</span>
            </div>
            <p className="engine-note">选在线会上传录音。</p>
            <label className="engine-field">
              <span>API 地址</span>
              <input
                type="text"
                placeholder="在此填入接口地址"
                value={onlineAsr.apiUrl}
                onChange={(e) => onOnlineAsr({ ...onlineAsr, apiUrl: e.target.value })}
              />
            </label>
            <label className="engine-field">
              <span>模型 ID</span>
              <input
                type="text"
                value={onlineAsr.modelId}
                onChange={(e) => onOnlineAsr({ ...onlineAsr, modelId: e.target.value })}
              />
            </label>
            <label className="engine-field">
              <span>API Key</span>
              <input
                type="password"
                value={onlineAsr.apiKey}
                onChange={(e) => onOnlineAsr({ ...onlineAsr, apiKey: e.target.value })}
              />
            </label>
            <div className="engine-actions">
              <button type="button" className="btn-ghost" onClick={() => showToast("测试功能在 P4 接入")}>
                测试连接
              </button>
              {engineDefault === "online" ? (
                <button type="button" className="btn-ghost" disabled>
                  已是默认引擎
                </button>
              ) : (
                <button type="button" className="btn-primary" onClick={() => onEngineDefault("online")}>
                  设为默认引擎
                </button>
              )}
            </div>
            <p className="engine-note">测试用内置 3 秒语音。</p>
          </div>
          <div className={`engine-card${engineDefault === "local" ? " selected" : ""}`}>
            <div className="engine-head">
              <span className="engine-title">本地语音识别</span>
              <button
                type="button"
                className="engine-badge as-button"
                onClick={() => showToast("已重新扫描：Whisper large-v3")}
              >
                已识别：Whisper large-v3
              </button>
            </div>
            <p className="engine-note">只扫固定文件夹，不联网。</p>
            <div className="engine-path">安装目录 / models</div>
            <p className="engine-note">模型请放到这个文件夹。</p>
            <div className="model-row">
              <span className="model-name">Whisper large-v3</span>
              <span className="model-meta">已在模型文件夹中 · 约 3.1 GB</span>
              <span className="model-badge">已下载</span>
            </div>
            <div className="engine-actions">
              <button type="button" className="btn-ghost" onClick={() => showToast("测试功能在 P4 接入")}>
                测试（试转一小段）
              </button>
              {engineDefault === "local" ? (
                <button type="button" className="btn-ghost" disabled>
                  已是默认引擎
                </button>
              ) : (
                <button type="button" className="btn-primary" onClick={() => onEngineDefault("local")}>
                  设为默认引擎
                </button>
              )}
            </div>
          </div>
        </SetRow>

        <SetRow
          icon="settings-summary"
          title="摘要引擎"
          sub="在线大模型生成摘要"
          value={summary.modelId}
          panel="summary" expanded={expanded.includes("summary")}
          onToggle={() => toggle("summary")}
        >
          <div className="engine-card selected">
            <div className="engine-head">
              <span className="engine-title">在线大模型</span>
              <span className="engine-badge">当前模型：{summary.modelId}</span>
            </div>
            <p className="engine-note">只用在线，不接本地。</p>
            <label className="engine-field">
              <span>API 地址</span>
              <input
                type="text"
                placeholder="在此填入接口地址"
                value={summary.apiUrl}
                onChange={(e) => onSummary({ ...summary, apiUrl: e.target.value })}
              />
            </label>
            <label className="engine-field">
              <span>模型 ID</span>
              <input
                type="text"
                value={summary.modelId}
                onChange={(e) => onSummary({ ...summary, modelId: e.target.value })}
              />
            </label>
            <label className="engine-field">
              <span>API Key</span>
              <input
                type="password"
                value={summary.apiKey}
                onChange={(e) => onSummary({ ...summary, apiKey: e.target.value })}
              />
            </label>
            <div className="engine-actions">
              <button type="button" className="btn-ghost" onClick={() => showToast("测试功能在 P4 接入")}>
                测试连接
              </button>
              {summaryDefault ? (
                <button type="button" className="btn-ghost" disabled>
                  已是默认引擎
                </button>
              ) : (
                <button type="button" className="btn-primary" onClick={() => onSummaryDefault(true)}>
                  设为默认引擎
                </button>
              )}
            </div>
            <p className="engine-note">测试用内置一段文字做摘要。</p>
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
              value={mic}
              onChange={(e) => {
                onMic(e.target.value);
                showToast(`麦克风：${deviceLabel(MIC_OPTIONS, e.target.value)}`);
              }}
            >
              {MIC_OPTIONS.map((o) => (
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
      </div>
    </div>
  );
}
