import { useEffect, useState } from "react";
import "./styles/themes.css";

// 一级导航：便签 / 笔记 / 录音 / 新闻，纯图标，无文字（PRD 已定）。
// P0 骨架阶段：三页只放占位内容，不实现功能；新闻是第二阶段内容。
type TabId = "memos" | "notes" | "recording" | "news";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "memos", label: "便签", icon: "M5 4h14v16l-3-2-4 2-4-2-3 2V4z" },
  { id: "notes", label: "笔记", icon: "M6 3h9l5 5v13H6V3z M14 3v6h6" },
  { id: "recording", label: "录音", icon: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M5 11a7 7 0 0 0 14 0 M12 18v3" },
  { id: "news", label: "新闻", icon: "M4 5h13v14H6a2 2 0 0 1-2-2V5z M17 8h3v9a2 2 0 0 1-2 2 M7 9h7 M7 13h7" },
];

function NavIcon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

// 6 套主题（变量见 src/styles/themes.css）；星暮紫蓝为默认（没选过时）。
const THEMES: { id: string; label: string }[] = [
  { id: "starlit_purple_blue", label: "星暮紫蓝" },
  { id: "warm_apricot", label: "暖杏色" },
  { id: "mint_morning", label: "薄荷晨露" },
  { id: "new_leaf", label: "青芽" },
  { id: "coral", label: "珊瑚" },
  { id: "lilac_mist", label: "丁香雾" },
];

const FONT_SIZES: { id: string; label: string }[] = [
  { id: "small", label: "小" },
  { id: "standard", label: "标准" },
  { id: "large", label: "大" },
];

const PLACEHOLDERS: Record<TabId, { title: string; text: string }> = {
  memos: { title: "便签", text: "便签功能在 P2 实现，这里先占位。" },
  notes: { title: "笔记", text: "笔记功能在 P3 实现，这里先占位。" },
  recording: { title: "录音", text: "录音功能在 P4 实现，这里先占位。" },
  news: { title: "新闻", text: "新闻功能在第二阶段上线，这里先占位。" },
};

export default function App() {
  const [tab, setTab] = useState<TabId>("memos");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState(
    () => localStorage.getItem("shimmer.theme") ?? "starlit_purple_blue",
  );
  const [fontSize, setFontSize] = useState(
    () => localStorage.getItem("shimmer.fontSize") ?? "standard",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("shimmer.theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.fontSize = fontSize;
    localStorage.setItem("shimmer.fontSize", fontSize);
  }, [fontSize]);

  const placeholder = PLACEHOLDERS[tab];

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="brand-drag" data-tauri-drag-region>
          <span className="brand-name">闪念</span>
        </div>
        <div className="title-actions">
          <button
            type="button"
            className="icon-button"
            title="设置"
            aria-label="设置"
            aria-pressed={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2.1-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2.1 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12a7 7 0 0 0 .1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2.1 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2.1-1.2l2.3 1 2-3.4-2-1.5A7 7 0 0 0 19 12z" />
            </svg>
          </button>
        </div>
      </header>

      <nav className="primary-nav" aria-label="一级导航">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id && !settingsOpen ? "active" : ""}
            title={t.label}
            aria-label={t.label}
            aria-pressed={tab === t.id && !settingsOpen}
            onClick={() => {
              setTab(t.id);
              setSettingsOpen(false);
            }}
          >
            <NavIcon path={t.icon} />
          </button>
        ))}
      </nav>

      <main className="content-stage">
        {settingsOpen ? (
          <section className="settings-stage">
            <div className="settings-heading">
              <h1>设置</h1>
              <p>骨架阶段：只开放主题与字号切换，其余设置项随 P5 落地。</p>
            </div>
            <div className="theme-list" role="group" aria-label="外观主题">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`theme-option${theme === t.id ? " selected" : ""}`}
                  aria-pressed={theme === t.id}
                  onClick={() => setTheme(t.id)}
                >
                  <span
                    className="theme-swatch"
                    data-theme-swatch={t.id}
                    aria-hidden="true"
                  />
                  <span className="theme-label">{t.label}</span>
                  <span className="theme-check" aria-hidden="true">
                    {theme === t.id ? "✓" : ""}
                  </span>
                </button>
              ))}
            </div>
            <div className="font-setting">
              <div className="setting-label">
                <strong>字号</strong>
                <span>三档</span>
              </div>
              <div className="font-options" role="group" aria-label="字号">
                {FONT_SIZES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={fontSize === f.id ? "active" : ""}
                    aria-pressed={fontSize === f.id}
                    onClick={() => setFontSize(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <section className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <NavIcon path={TABS.find((t) => t.id === tab)!.icon} />
            </div>
            <strong>{placeholder.title}</strong>
            <p>{placeholder.text}</p>
          </section>
        )}
      </main>
    </div>
  );
}
