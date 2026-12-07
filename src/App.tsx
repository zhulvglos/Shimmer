import { useEffect, useState } from "react";
import "./styles/themes.css";
import { getCurrentWindow } from "@tauri-apps/api/window";

type TabId = "memos" | "notes" | "recording" | "news";

// 一级导航：便签 / 笔记 / 录音 / 新闻，纯图标，无文字（PRD 已定）。
// 图标路径取自 Figma「闪念-便签页-图标方案」导出的 41 个图标
// （nav-memo / nav-notes / nav-recording / nav-news）；选中与未选中
// 只差描边颜色，颜色由 CSS 的 currentColor 跟主题走。
const TABS: { id: TabId; label: string; paths: string[] }[] = [
  { id: "memos", label: "便签", paths: ["M16.625 7.125C16.6256 6.87413 16.5765 6.62562 16.4806 6.39381C16.3847 6.162 16.2438 5.95149 16.0661 5.77442L13.2256 2.93392C13.0485 2.7562 12.838 2.61532 12.6062 2.51939C12.3744 2.42346 12.1259 2.37438 11.875 2.375H3.95833C3.53841 2.375 3.13568 2.54181 2.83875 2.83875C2.54181 3.13568 2.375 3.53841 2.375 3.95833V15.0417C2.375 15.4616 2.54181 15.8643 2.83875 16.1613C3.13568 16.4582 3.53841 16.625 3.95833 16.625H15.0417C15.4616 16.625 15.8643 16.4582 16.1613 16.1613C16.4582 15.8643 16.625 15.4616 16.625 15.0417V7.125Z", "M11.875 2.375V6.33333C11.875 6.5433 11.9584 6.74466 12.1069 6.89313C12.2553 7.04159 12.4567 7.125 12.6667 7.125H16.625"] },
  { id: "notes", label: "笔记", paths: ["M10.6083 1.58333H4.75C4.33007 1.58333 3.92735 1.75015 3.63041 2.04708C3.33348 2.34401 3.16667 2.74674 3.16667 3.16667V15.8333C3.16667 16.2533 3.33348 16.656 3.63041 16.9529C3.92735 17.2499 4.33007 17.4167 4.75 17.4167H14.25C14.6699 17.4167 15.0727 17.2499 15.3696 16.9529C15.6665 16.656 15.8333 16.2533 15.8333 15.8333V9.975", "M1.58333 4.75H4.75", "M1.58333 7.91667H4.75", "M1.58333 11.0833H4.75", "M1.58333 14.25H4.75", "M16.9242 4.45392C17.2396 4.13855 17.4168 3.71083 17.4168 3.26483C17.4168 2.81884 17.2396 2.39111 16.9242 2.07575C16.6089 1.76039 16.1812 1.58322 15.7352 1.58322C15.2892 1.58322 14.8614 1.76039 14.5461 2.07575L10.5798 6.04358C10.3916 6.2317 10.2538 6.46422 10.1792 6.71967L9.51662 8.99175C9.49676 9.05987 9.49556 9.13208 9.51318 9.20082C9.53079 9.26956 9.56655 9.3323 9.61673 9.38248C9.6669 9.43266 9.72965 9.46842 9.79839 9.48603C9.86713 9.50364 9.93934 9.50245 10.0075 9.48258L12.2795 8.81996C12.535 8.74537 12.7675 8.6076 12.9556 8.41938L16.9242 4.45392Z"] },
  { id: "recording", label: "录音", paths: ["M9.5 15.0417V17.4167", "M15.0417 7.91667V9.5C15.0417 10.9697 14.4578 12.3793 13.4185 13.4185C12.3793 14.4578 10.9697 15.0417 9.5 15.0417C8.03026 15.0417 6.62071 14.4578 5.58145 13.4185C4.54219 12.3793 3.95833 10.9697 3.95833 9.5V7.91667", "M9.5 1.58333C10.8117 1.58333 11.875 2.64666 11.875 3.95833V9.5C11.875 10.8117 10.8117 11.875 9.5 11.875C8.18832 11.875 7.125 10.8117 7.125 9.5V3.95833C7.125 2.64666 8.18832 1.58333 9.5 1.58333Z"] },
  { id: "news", label: "新闻", paths: ["M11.875 14.25H7.91667", "M14.25 11.0833H7.91667", "M3.16667 17.4167H15.8333C16.2533 17.4167 16.656 17.2499 16.9529 16.9529C17.2499 16.656 17.4167 16.2533 17.4167 15.8333V3.16667C17.4167 2.74674 17.2499 2.34401 16.9529 2.04708C16.656 1.75015 16.2533 1.58333 15.8333 1.58333H6.33333C5.91341 1.58333 5.51068 1.75015 5.21375 2.04708C4.91681 2.34401 4.75 2.74674 4.75 3.16667V7.125M3.16667 17.4167C3.58659 17.4167 3.98932 17.2499 4.28625 16.9529C4.58318 16.656 4.75 16.2533 4.75 15.8333V7.125M3.16667 17.4167C2.74674 17.4167 2.34401 17.2499 2.04708 16.9529C1.75015 16.656 1.58333 16.2533 1.58333 15.8333V8.70833C1.58333 8.28841 1.75015 7.88568 2.04708 7.58875C2.34401 7.29182 2.74674 7.125 3.16667 7.125H4.75", "M8.70833 4.75H13.4583C13.8956 4.75 14.25 5.10444 14.25 5.54167V7.125C14.25 7.56223 13.8956 7.91667 13.4583 7.91667H8.70833C8.27111 7.91667 7.91667 7.56223 7.91667 7.125V5.54167C7.91667 5.10444 8.27111 4.75 8.70833 4.75Z"] },
];

function NavIcon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 19 19" aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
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

// 左上角品牌：Figma「闪念-logo」的渐变 logo（莫比乌斯 N + 圆点，透明底）
// + “闪念”文字；效果同欢迎页左上角。
function BrandLogo() {
  return (
    <svg viewBox="0 0 272 272" fill="none" aria-hidden="true" style={{ width: 20, height: 20, flex: "none" }}>

<g id="&#230;&#152;&#159;&#230;&#154;&#174;&#231;&#180;&#171;&#232;&#147;&#157; &#194;&#183; &#231;&#159;&#162;&#233;&#135;&#143; Logo">
<g id="logo-body">
<use xlinkHref="#stroke0_0_4" fill="url(#paint0_linear_0_4)"/>
<use xlinkHref="#stroke0_0_4" fill="url(#paint1_radial_0_4)"/>
</g>
<path id="logo-dot" d="M99.7901 71.264C106.7 71.264 112.302 65.6622 112.302 58.752C112.302 51.8418 106.7 46.24 99.7901 46.24C92.8799 46.24 87.2781 51.8418 87.2781 58.752C87.2781 65.6622 92.8799 71.264 99.7901 71.264Z" fill="url(#paint2_linear_0_4)"/>
</g>
<defs>
<linearGradient id="paint0_linear_0_4" x1="40.8" y1="187" x2="195.5" y2="173.4" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.26" stopColor="#CE8FFA"/>
<stop offset="0.43" stopColor="#8E5ED6"/>
<stop offset="0.61" stopColor="#622CEF"/>
<stop offset="0.76" stopColor="#3C36F3"/>
<stop offset="0.86" stopColor="#2456FF"/>
<stop offset="1" stopColor="#4F6BFF"/>
</linearGradient>
<radialGradient id="paint1_radial_0_4" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(211.48 60.86) scale(78.2 126.48)">
<stop stopColor="#73D5FC"/>
<stop offset="0.27" stopColor="#4BC7FC" stopOpacity="0.960784"/>
<stop offset="0.56" stopColor="#0EA8FC" stopOpacity="0.87451"/>
<stop offset="0.83" stopColor="#008DFC" stopOpacity="0.419608"/>
<stop offset="1" stopColor="#008DFC" stopOpacity="0"/>
</radialGradient>
<linearGradient id="paint2_linear_0_4" x1="95.5401" y1="48.62" x2="106.42" y2="67.32" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.27" stopColor="#DFA6FC"/>
<stop offset="0.69" stopColor="#8E5ED6"/>
<stop offset="1" stopColor="#7738F2"/>
</linearGradient>
<path id="stroke0_0_4" d="M214.88 59.16C188.068 63.9608 167.379 94.0338 150.62 114.58C135.714 99.3684 121.611 77.6288 99.28 77.86C78.7746 78.591 66.4326 97.7636 57.12 113.56C44.9786 137.19 34.0986 162.421 33.32 190.74C33.4084 203.922 38.0664 220.612 54.06 220.32C82.5656 217.216 104.516 184.46 124.1 164.56L174.76 225.76C192.44 201.8 208.066 177.167 220.32 150.96C228.562 131.23 237.14 111.173 238 88.4C238.289 80.1516 236.83 72.6614 232.56 66.3C227.82 60.7376 222.112 58.6772 214.88 59.16ZM89.76 123.42L120.36 160.14C104.224 176.729 85.8398 201.001 64.6 207.4C59.6564 208.661 56.3618 203.16 56.78 198.56C58.7112 171.173 75.038 145.316 89.76 123.42ZM208.08 72.08C213.078 72.9334 214.367 76.8332 214.88 81.26C212.626 107.467 198.132 132.029 184.62 153.34L154.36 118.32C169.058 101.949 186.449 76.7312 208.08 72.08Z" fillRule="evenodd" clipRule="evenodd"/>
</defs>
    </svg>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>("memos");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getCurrentWindow()
      .isAlwaysOnTop()
      .then((v) => {
        if (!cancelled) setPinned(v);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    void getCurrentWindow().setAlwaysOnTop(next);
  };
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
          <BrandLogo />
          <span className="brand-name">闪念</span>
        </div>
        <div className="title-actions">
          <button
            type="button"
            className="icon-button"
            title="置顶窗口"
            aria-label="置顶窗口"
            aria-pressed={pinned}
            onClick={togglePin}
          >
            <svg viewBox="0 0 18 18" aria-hidden="true">
              <path d="M9 12.75V16.5" />
              <path d="M6.75 8.07C6.74985 8.34906 6.67186 8.62255 6.52479 8.85972C6.37772 9.09688 6.16741 9.28832 5.9175 9.4125L4.5825 10.0875C4.33259 10.2117 4.12228 10.4031 3.97521 10.6403C3.82814 10.8774 3.75015 11.1509 3.75 11.43V12C3.75 12.1989 3.82902 12.3897 3.96967 12.5303C4.11032 12.671 4.30109 12.75 4.5 12.75H13.5C13.6989 12.75 13.8897 12.671 14.0303 12.5303C14.171 12.3897 14.25 12.1989 14.25 12V11.43C14.2499 11.1509 14.1719 10.8774 14.0248 10.6403C13.8777 10.4031 13.6674 10.2117 13.4175 10.0875L12.0825 9.4125C11.8326 9.28832 11.6223 9.09688 11.4752 8.85972C11.3281 8.62255 11.2501 8.34906 11.25 8.07V5.25C11.25 5.05109 11.329 4.86032 11.4697 4.71967C11.6103 4.57902 11.8011 4.5 12 4.5C12.3978 4.5 12.7794 4.34196 13.0607 4.06066C13.342 3.77936 13.5 3.39782 13.5 3C13.5 2.60218 13.342 2.22064 13.0607 1.93934C12.7794 1.65804 12.3978 1.5 12 1.5H6C5.60218 1.5 5.22064 1.65804 4.93934 1.93934C4.65804 2.22064 4.5 2.60218 4.5 3C4.5 3.39782 4.65804 3.77936 4.93934 4.06066C5.22064 4.34196 5.60218 4.5 6 4.5C6.19891 4.5 6.38968 4.57902 6.53033 4.71967C6.67098 4.86032 6.75 5.05109 6.75 5.25V8.07Z" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            title="设置"
            aria-label="设置"
            aria-pressed={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <svg viewBox="0 0 18 18" aria-hidden="true">
              <path d="M7.25325 3.102C7.29457 2.66725 7.4965 2.26353 7.81958 1.96971C8.14265 1.67589 8.56367 1.51307 9.00037 1.51307C9.43708 1.51307 9.8581 1.67589 10.1812 1.96971C10.5043 2.26353 10.7062 2.66725 10.7475 3.102C10.7723 3.38284 10.8645 3.65356 11.0161 3.89125C11.1677 4.12895 11.3744 4.32661 11.6186 4.46751C11.8628 4.60841 12.1374 4.6884 12.419 4.70072C12.7007 4.71303 12.9812 4.6573 13.2367 4.53825C13.6336 4.35808 14.0833 4.33201 14.4983 4.46511C14.9132 4.59821 15.2639 4.88096 15.4819 5.25833C15.6999 5.63569 15.7697 6.08068 15.6777 6.50668C15.5857 6.93268 15.3385 7.30921 14.9843 7.563C14.7535 7.72489 14.5652 7.93996 14.4352 8.19002C14.3052 8.44008 14.2373 8.71778 14.2373 8.99963C14.2373 9.28147 14.3052 9.55917 14.4352 9.80923C14.5652 10.0593 14.7535 10.2744 14.9843 10.4363C15.3385 10.69 15.5857 11.0666 15.6777 11.4926C15.7697 11.9186 15.6999 12.3636 15.4819 12.7409C15.2639 13.1183 14.9132 13.401 14.4983 13.5341C14.0833 13.6672 13.6336 13.6412 13.2367 13.461C12.9812 13.3419 12.7007 13.2862 12.419 13.2985C12.1374 13.3108 11.8628 13.3908 11.6186 13.5317C11.3744 13.6726 11.1677 13.8703 11.0161 14.108C10.8645 14.3457 10.7723 14.6164 10.7475 14.8973C10.7062 15.332 10.5043 15.7357 10.1812 16.0295C9.8581 16.3234 9.43708 16.4862 9.00037 16.4862C8.56367 16.4862 8.14265 16.3234 7.81958 16.0295C7.4965 15.7357 7.29457 15.332 7.25325 14.8973C7.22846 14.6163 7.13632 14.3455 6.98465 14.1077C6.83298 13.8699 6.62623 13.6722 6.38192 13.5313C6.13762 13.3904 5.86295 13.3104 5.58118 13.2982C5.29942 13.2859 5.01885 13.3418 4.76325 13.461C4.36642 13.6412 3.91674 13.6672 3.50175 13.5341C3.08676 13.401 2.73613 13.1183 2.51811 12.7409C2.3001 12.3636 2.23029 11.9186 2.32227 11.4926C2.41425 11.0666 2.66145 10.69 3.01575 10.4363C3.24646 10.2744 3.4348 10.0593 3.56482 9.80923C3.69484 9.55917 3.76272 9.28147 3.76272 8.99963C3.76272 8.71778 3.69484 8.44008 3.56482 8.19002C3.4348 7.93996 3.24646 7.72489 3.01575 7.563C2.66195 7.30908 2.41519 6.9327 2.32343 6.50699C2.23166 6.08128 2.30146 5.63666 2.51924 5.25953C2.73702 4.88241 3.08723 4.59973 3.50182 4.46643C3.9164 4.33313 4.36574 4.35873 4.7625 4.53825C5.01807 4.6573 5.29856 4.71303 5.58023 4.70072C5.86189 4.6884 6.13645 4.60841 6.38065 4.46751C6.62486 4.32661 6.83152 4.12895 6.98315 3.89125C7.13478 3.65356 7.22691 3.38284 7.25175 3.102" />
              <path d="M11.25 9C11.25 10.2426 10.2426 11.25 9 11.25C7.75736 11.25 6.75 10.2426 6.75 9C6.75 7.75736 7.75736 6.75 9 6.75C10.2426 6.75 11.25 7.75736 11.25 9Z" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            title="最小化"
            aria-label="最小化"
            onClick={() => {
              void getCurrentWindow().minimize();
            }}
          >
            <svg viewBox="0 0 15 15" aria-hidden="true">
              <path d="M3.125 7.5H11.875" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            title="最大化"
            aria-label="最大化"
            onClick={() => {
              void getCurrentWindow().toggleMaximize();
            }}
          >
            <svg viewBox="0 0 15 15" aria-hidden="true">
              <path d="M3.125 1.875H11.875C12.5654 1.875 13.125 2.43464 13.125 3.125V11.875C13.125 12.5654 12.5654 13.125 11.875 13.125H3.125C2.43464 13.125 1.875 12.5654 1.875 11.875V3.125C1.875 2.43464 2.43464 1.875 3.125 1.875Z" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            title="关闭"
            aria-label="关闭"
            onClick={() => {
              void getCurrentWindow().close();
            }}
          >
            <svg viewBox="0 0 15 15" aria-hidden="true">
              <path d="M11.25 3.75L3.75 11.25" />
              <path d="M3.75 3.75L11.25 11.25" />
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
            <NavIcon paths={t.paths} />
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
              <NavIcon paths={TABS.find((t) => t.id === tab)!.paths} />
            </div>
            <strong>{placeholder.title}</strong>
            <p>{placeholder.text}</p>
          </section>
        )}
      </main>
    </div>
  );
}
