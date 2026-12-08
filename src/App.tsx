import { useCallback, useEffect, useRef, useState } from "react";
import "./styles/themes.css";
import { getCurrentWindow, LogicalPosition } from "@tauri-apps/api/window";
import { FIG_ICONS } from "./icons";

type TabId = "memos" | "notes" | "recording" | "news";

/* ---------- localStorage 小工具 ---------- */
function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* 存储满了就只放内存 */
      }
    },
    [key],
  );
  return [value, set];
}

/* ---------- P1：数据目录（localStorage 模拟；真实文件系统待接，见 stage1-breakdown.md P1 记录） ---------- */
type FolderKind = "shimmer" | "empty" | "foreign";
interface FolderRecord {
  path: string;
  kind: FolderKind;
  accountName: string;
  avatar: string | null;
  nutstoreAccount: string | null;
}
/* 同步读 localStorage（供启动时决定进主界面 / 欢迎页 / 恢复页） */
function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
function normalizePath(p: string): string {
  return p.trim().replace(/[\\/]+$/, "");
}
function folderNameOf(path: string): string {
  const parts = normalizePath(path).split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : normalizePath(path);
}

/* ---------- Figma 图标（描边用 currentColor，filled 路径用 currentColor 填充） ---------- */
function FigIcon({ name, className }: { name: string; className?: string }) {
  const icon = FIG_ICONS[name];
  if (!icon) return null;
  return (
    <svg viewBox={icon.viewBox} aria-hidden="true" className={className}>
      {icon.paths.map((d, i) =>
        icon.filled[i] ? (
          <path key={i} d={d} fill="currentColor" stroke="none" />
        ) : (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth={icon.widths[i] || 1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </svg>
  );
}

/* 通用小 chevron（‹ › ˄ ˅，Figma 41 图标里没有方向箭头，这里手画细线） */
function Chevron({ dir }: { dir: "left" | "right" | "up" | "down" }) {
  const d =
    dir === "left"
      ? "M15 18l-6-6 6-6"
      : dir === "right"
        ? "M9 18l6-6-6-6"
        : dir === "up"
          ? "M18 15l-6-6-6 6"
          : "M6 9l6 6 6-6";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/* Demo 原型里的羽毛风线条图标（24×24，描边 1.8）：头像菜单与启动页选项卡用。
 * Figma 41 图标里没有登录/登出/铅笔/图片/云上传这几种，这里按 Demo 原样内联路径数据。 */
function FeatherIcon({
  kind,
  className,
}: {
  kind: "login" | "edit" | "image" | "folder" | "logout" | "cloudUp" | "folderPlus" | "folderOpen";
  className?: string;
}) {
  const paths: Record<string, React.ReactNode> = {
    login: (
      <>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="m16 17 5-5-5-5" />
        <path d="M21 12H9" />
      </>
    ),
    edit: <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2.5" />
        <circle cx="9" cy="9" r="1.8" />
        <path d="m21 15-4.3-4.3a1.5 1.5 0 0 0-2.1 0L6 19.3" />
      </>
    ),
    folder: (
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    ),
    logout: (
      <>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <path d="m10 17-5-5 5-5" />
        <path d="M15 12H5" />
      </>
    ),
    cloudUp: (
      <>
        <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
        <path d="M12 16.6v-4.8M9.8 13.9l2.2-2.2 2.2 2.2" />
      </>
    ),
    folderPlus: (
      <>
        <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        <path d="M12 10.5v6M9 13.5h6" />
      </>
    ),
    folderOpen: (
      <>
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
        <path d="M2 13h20l-2.2 6.2a2 2 0 0 1-1.9 1.3H6.1a2 2 0 0 1-1.9-1.3L2 13Z" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[kind]}
    </svg>
  );
}

/* Demo 启动页选项卡右侧的小箭头（6×11，细线 chevron） */
function ChevronSm() {
  return (
    <svg
      width="6"
      height="11"
      viewBox="0 0 6 11"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 1l4 4.5L1 10" />
    </svg>
  );
}

/* ---------- 一级导航：便签 / 笔记 / 录音 / 新闻，纯图标，无文字 ---------- */
/* 图标路径取自 Figma 导出的 41 个图标（nav-memo / nav-notes / nav-recording / nav-news） */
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

// 左上角品牌：Figma「闪念-logo」的渐变 logo（莫比乌斯 N + 圆点，透明底）
// + “闪念”文字；效果同欢迎页左上角。
function BrandLogo({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 272 272" fill="none" aria-hidden="true" style={{ width: size, height: size, flex: "none" }}>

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

/* ---------- 二级导航（Demo：纯图标胶囊，无文字，含义靠 title/悬停） ---------- */
interface SubDef {
  id: string;
  icon: string;
  title: string;
  muted?: boolean;
}
const SUBNAV: Record<TabId, SubDef[]> = {
  memos: [
    { id: "new", icon: "secondary-add", title: "新建便签" },
    { id: "todo", icon: "secondary-todo", title: "待办" },
    { id: "done", icon: "secondary-done", title: "已办" },
    { id: "recycle", icon: "secondary-recycle", title: "回收站（保留 30 天）" },
  ],
  notes: [
    { id: "new", icon: "secondary-add", title: "新建笔记" },
    { id: "fav", icon: "secondary-star-outline", title: "收藏" },
    { id: "recycle", icon: "secondary-recycle", title: "回收站（保留 30 天）" },
  ],
  recording: [
    { id: "mic", icon: "secondary-recording-mic", title: "开始录音（点一下直接开录，再按暂停 / 继续）", muted: true },
    { id: "transcribed", icon: "secondary-transcribed", title: "已转写" },
    { id: "untranscribed", icon: "secondary-untranscribed", title: "未转写" },
    { id: "recycle", icon: "secondary-recycle", title: "回收站（保留 30 天）" },
  ],
  news: [
    { id: "interest", icon: "secondary-ai-news", title: "兴趣资讯" },
    { id: "hot", icon: "secondary-hot", title: "热点榜", muted: true },
    { id: "model", icon: "secondary-model", title: "模型资讯", muted: true },
  ],
};

/* 计数横条与空态文案（Demo 原文，P0 无数据所以全是 0） */
const COUNT_LABEL: Record<TabId, Record<string, string>> = {
  memos: { "": "便签 · 0 条", todo: "待办 · 0 条", done: "已办 · 0 条", recycle: "回收站 · 0 条" },
  notes: { "": "笔记 · 0 篇", fav: "收藏 · 0 篇", recycle: "回收站 · 0 篇" },
  recording: { "": "录音 · 0 条", transcribed: "已转写 · 0 条", untranscribed: "未转写 · 0 条", recycle: "回收站 · 0 条" },
  news: {},
};
const EMPTY_TEXT: Record<TabId, Record<string, string>> = {
  memos: { "": "这里还没有便签", todo: "这里还没有便签", done: "这里还没有便签", recycle: "回收站是空的" },
  notes: { "": "还没有笔记，点 + 写第一篇", fav: "还没有收藏的笔记，点卡片上的星标就收藏", recycle: "回收站是空的" },
  recording: { "": "还没有录音，点上方的话筒图标开始录", transcribed: "这里还没有录音", untranscribed: "这里还没有录音", recycle: "回收站是空的" },
  news: {},
};

/* ---------- 录音设备（Demo 示例值；P4 改为枚举本机真实设备） ---------- */
interface DeviceOpt {
  id: string;
  label: string;
  virtual?: boolean;
}
const MIC_OPTIONS: DeviceOpt[] = [
  { id: "default", label: "系统默认" },
  { id: "mic-array", label: "麦克风阵列 (Realtek(R) Audio)" },
  { id: "bt-mic", label: "蓝牙耳机麦克风 (AirPods Pro)" },
  { id: "usb-mic", label: "USB 麦克风 (FIFINE K688)" },
  { id: "todesk-mic", label: "麦克风 (ToDesk Virtual Audio)", virtual: true },
];
const SPEAKER_OPTIONS: DeviceOpt[] = [
  { id: "default", label: "系统默认" },
  { id: "spk-realtek", label: "扬声器 (Realtek(R) Audio)" },
  { id: "bt-spk", label: "蓝牙耳机 (AirPods Pro)" },
  { id: "hdmi-spk", label: "显示器音箱 (HDMI)" },
  { id: "todesk-spk", label: "扬声器 (ToDesk Virtual Audio)", virtual: true },
];
const deviceLabel = (opts: DeviceOpt[], id: string): string => {
  const o = opts.find((x) => x.id === id);
  if (!o) return "";
  return o.virtual ? `${o.label}（虚拟）` : o.label;
};

/* ---------- 快捷指令（Demo 默认值；P0 只接通壳子里的几个：切页/搜索/最小化） ---------- */
const SHORTCUT_DEFAULTS: Record<string, string> = {
  "rec-toggle": "Ctrl+Alt+R",
  "rec-stop": "Ctrl+Alt+S",
  "new-memo": "Ctrl+Alt+B",
  "new-note": "Ctrl+Alt+N",
  search: "Ctrl+Alt+F",
  popup: "Ctrl+Alt+Q",
  minimize: "Ctrl+Alt+M",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  newline: "Enter",
  "save-note": "Ctrl+S",
  "tab-memos": "Ctrl+1",
  "tab-notes": "Ctrl+2",
  "tab-recording": "Ctrl+3",
  "tab-news": "Ctrl+4",
};
const SHORTCUT_ROWS: { group: string; id: string; desc: string }[] = [
  { group: "全局", id: "rec-toggle", desc: "录音 开始 / 暂停 / 继续（按一下循环切换状态）" },
  { group: "全局", id: "rec-stop", desc: "录音停止（结束录音并保存）" },
  { group: "全局", id: "new-memo", desc: "新建便签（在任何界面新建便签）" },
  { group: "全局", id: "new-note", desc: "新建笔记（在任何界面新建笔记）" },
  { group: "全局", id: "search", desc: "全局搜索（搜索便签与笔记全文）" },
  { group: "全局", id: "popup", desc: "界面弹出 / 收回（靠边隐藏时弹出固定，再按收回）" },
  { group: "全局", id: "minimize", desc: "最小化（把窗口最小化）" },
  { group: "应用内", id: "undo", desc: "撤销（撤销上一步操作）" },
  { group: "应用内", id: "redo", desc: "重做（或 Ctrl+Shift+Z）" },
  { group: "应用内", id: "newline", desc: "换行（便签与笔记里换行）" },
  { group: "应用内", id: "save-note", desc: "保存笔记（保存当前笔记）" },
  { group: "应用内", id: "tab-memos", desc: "切换顶栏 · 便签（切换到便签页）" },
  { group: "应用内", id: "tab-notes", desc: "切换顶栏 · 笔记（切换到笔记页）" },
  { group: "应用内", id: "tab-recording", desc: "切换顶栏 · 录音（切换到录音页）" },
  { group: "应用内", id: "tab-news", desc: "切换顶栏 · 新闻（切换到新闻页）" },
];

/* ---------- 兴趣资讯五个方向（总览卡片名 / 列表标题名） ---------- */
const NEWS_DIRS = [
  { id: "ai", card: "AI", list: "AI" },
  { id: "finance", card: "财经", list: "财经" },
  { id: "money", card: "金融", list: "金融" },
  { id: "world", card: "政治", list: "国际局势" },
  { id: "design", card: "海外设计", list: "海外设计" },
];

/* 组合键字符串（Ctrl+Alt+R / Enter 这类），供快捷指令改键与全局按键匹配用 */
function comboOf(e: KeyboardEvent | React.KeyboardEvent): string | null {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  const k = e.key;
  if (k === "Control" || k === "Alt" || k === "Shift" || k === "Meta") return null;
  parts.push(k.length === 1 ? k.toUpperCase() : k);
  return parts.join("+");
}

/* ---------- 通用弹窗 ---------- */
function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function ConfirmDialog({
  title,
  text,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  text?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal onClose={onCancel}>
      <div className="confirm-title">{title}</div>
      {text ? <p className="confirm-text">{text}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="btn-primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- 底栏：头像 + 账户名 + 消息区 + 表情位 ---------- */
interface BbMessage {
  text: string;
  emoji: string;
  key: number;
}
function BottomBar({
  accountName,
  avatarDataUrl,
  loggedIn,
  message,
  onMessageDone,
  onBell,
  onOpenLogin,
  onOpenRename,
  onOpenAvatar,
  onOpenSwitch,
  onLogout,
  onLogoutAccount,
}: {
  accountName: string;
  avatarDataUrl: string | null;
  loggedIn: boolean;
  message: BbMessage | null;
  onMessageDone: () => void;
  onBell: () => void;
  onOpenLogin: () => void;
  onOpenRename: () => void;
  onOpenAvatar: () => void;
  onOpenSwitch: () => void;
  onLogout: () => void;
  onLogoutAccount: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pick = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };
  return (
    <footer className="bottombar">
      <button
        type="button"
        className="avatar-btn"
        title="头像菜单"
        aria-label="头像菜单"
        onClick={() => setMenuOpen((v) => !v)}
      >
        {avatarDataUrl ? (
          <img src={avatarDataUrl} alt="" className="avatar-img" />
        ) : (
          <FigIcon name="avatar-person" className="avatar-icon" />
        )}
      </button>
      <span className="account-name">{accountName}</span>
      <div className="bb-msg">
        {message ? (
          <span key={message.key} className="bb-msg-text" onAnimationEnd={onMessageDone}>
            {message.text}
          </span>
        ) : null}
      </div>
      <div className="bb-emoji-slot">
        {message ? (
          <span className="bb-emoji">{message.emoji}</span>
        ) : (
          <button type="button" className="bb-bell" title="提醒" aria-label="提醒" onClick={onBell}>
            <FigIcon name="bell-unset" className="bb-bell-icon" />
          </button>
        )}
      </div>
      {menuOpen ? (
        <>
          <div
            className="avatar-menu-backdrop"
            aria-hidden="true"
            onMouseDown={() => setMenuOpen(false)}
          />
          <div className="avatar-menu" role="menu">
            <button
              type="button"
              className="am-item"
              role="menuitem"
              onClick={pick(loggedIn ? onLogout : onOpenLogin)}
            >
              <FeatherIcon kind="login" />
              <span>{loggedIn ? "退出登录" : "登录坚果云"}</span>
            </button>
            <button type="button" className="am-item" role="menuitem" onClick={pick(onOpenRename)}>
              <FeatherIcon kind="edit" />
              <span>修改用户名</span>
            </button>
            <button type="button" className="am-item" role="menuitem" onClick={pick(onOpenAvatar)}>
              <FeatherIcon kind="image" />
              <span>修改头像</span>
            </button>
            <button type="button" className="am-item" role="menuitem" onClick={pick(onOpenSwitch)}>
              <FeatherIcon kind="folder" />
              <span>切换本地账号</span>
            </button>
            <button
              type="button"
              className="am-item"
              role="menuitem"
              onClick={pick(onLogoutAccount)}
            >
              <FeatherIcon kind="logout" />
              <span>退出账号</span>
            </button>
          </div>
        </>
      ) : null}
    </footer>
  );
}

/* ---------- 全局搜索条（顶栏与一级导航之间；P0 无数据，搜什么都无结果） ---------- */
function SearchBar({
  query,
  onQuery,
  onClose,
  inputRef,
}: {
  query: string;
  onQuery: (q: string) => void;
  onClose: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="search-wrap">
      <div className="searchbar">
        <FigIcon name="window-search" className="searchbar-icon" />
        <input
          ref={inputRef}
          className="search-input"
          type="text"
          value={query}
          placeholder="搜索便签和笔记"
          aria-label="全局搜索"
          onChange={(e) => onQuery(e.target.value)}
        />
        <button
          type="button"
          className="search-clear"
          aria-label="清空"
          onClick={() => {
            if (query) onQuery("");
            else onClose();
          }}
        >
          ✕
        </button>
      </div>
      {query ? (
        <div className="search-results">
          <div className="search-no-result">没有找到相关内容</div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- 启动页 ---------- */
type BootState =
  | { page: "welcome" }
  | { page: "local" }
  | { page: "newFolder"; from: "local" | "switch" | "recovery" }
  | { page: "openExisting"; from: "local" | "recovery" }
  | { page: "login"; from: "welcome" | "menu" }
  | { page: "recovery"; reason: "missing" | "corrupt" };

function BootTopBar({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <div className="boot-topbar">
      {onBack ? (
        <button type="button" className="boot-back" aria-label="返回" onClick={onBack}>
          <Chevron dir="left" />
        </button>
      ) : null}
      <span className="boot-title">{title}</span>
    </div>
  );
}

function BootHero({
  title,
  sub,
  align = "center",
  variant,
  children,
}: {
  title: string;
  sub: string;
  align?: "center" | "left";
  variant?: "welcome" | "login" | "new";
  children?: React.ReactNode;
}) {
  return (
    <div className={`boot-hero${variant ? ` boot-hero--${variant}` : ""} ${align}`}>
      {children}
      <div className={`boot-hero-title${variant ? ` boot-hero-title--${variant}` : ""}`}>{title}</div>
      <div className="boot-hero-sub">{sub}</div>
    </div>
  );
}

function BootOption({
  title,
  sub,
  icon,
  onClick,
}: {
  title: string;
  sub: string;
  icon?: "cloudUp" | "folder" | "folderPlus" | "folderOpen";
  onClick: () => void;
}) {
  return (
    <button type="button" className="boot-option" onClick={onClick}>
      {icon ? (
        <span className="boot-option-tile">
          <FeatherIcon kind={icon} />
        </span>
      ) : null}
      <span className="boot-option-text">
        <span className="boot-option-title">{title}</span>
        <span className="boot-option-sub">{sub}</span>
      </span>
      <span className="boot-option-arrow">
        <ChevronSm />
      </span>
    </button>
  );
}

function BootInfo({ title, text }: { title: string; text: string }) {
  return (
    <div className="boot-info">
      <div className="boot-info-title">{title}</div>
      <div className="boot-info-text">{text}</div>
    </div>
  );
}

/* 坚果云原 logo（橡子＋云朵矢量 49×36）：逐字取自 Demo index.html 的 nutLogoSVG。
 * 渐变 id nutGold / nutCap 在本文档内唯一，与 BrandLogo 的 paint id 不冲突。 */
function NutstoreLogo() {
  return (
    <svg width="49" height="36" viewBox="0 0 49 36" aria-hidden="true" className="nutstore-logo">
      <defs>
        <linearGradient id="nutGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6d488" />
          <stop offset=".55" stopColor="#e9b558" />
          <stop offset="1" stopColor="#d99a35" />
        </linearGradient>
        <linearGradient id="nutCap" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a06a2c" />
          <stop offset="1" stopColor="#7c4c1c" />
        </linearGradient>
      </defs>
      <g transform="translate(3,1.5)">
        <path
          d="M20.5 27.8H8.2c-3.4 0-6-2.5-6-5.7 0-3 2.3-5.5 5.3-5.9.6-3.9 3.9-6.7 7.9-6.7 2.3 0 4.4 1 5.7 2.6"
          fill="none"
          stroke="#9c6b30"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M33 6.4c.4-1.9 1.9-3.2 3.8-3.4"
          fill="none"
          stroke="#7a4a21"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M21.5 13.4c0-4.4 4.3-7.4 9.6-7.4s9.6 3 9.6 7.4c0 1.5-1.2 2.6-2.7 2.6H24.2c-1.5 0-2.7-1.1-2.7-2.6Z"
          fill="url(#nutCap)"
        />
        <path
          d="M24.4 16h13.4c-.3 6.8-2.9 12-6.7 15.4C27.3 28 24.7 22.8 24.4 16Z"
          fill="url(#nutGold)"
        />
        <path
          d="M37.8 16c-.3 6.8-2.9 12-6.7 15.4 1.9-3.9 2.7-9.1 2.5-15.4Z"
          fill="#c07f2a"
          opacity=".45"
        />
      </g>
    </svg>
  );
}

function BootFlow({
  boot,
  accountName,
  activeFolder,
  onNavigate,
  onEnterMain,
  onBackToMain,
  onBackToRecovery,
  onReopenSwitch,
  onFolderReady,
  onRegisterFolder,
  onLoginAttempt,
  showToast,
}: {
  boot: BootState;
  accountName: string;
  activeFolder: string | null;
  onNavigate: (b: BootState) => void;
  onEnterMain: () => void;
  onBackToMain: () => void;
  onBackToRecovery: () => void;
  onReopenSwitch: () => void;
  onFolderReady: (rec: FolderRecord) => void;
  onRegisterFolder: (rec: FolderRecord) => void;
  onLoginAttempt: (account: string, password: string) => void;
  showToast: (text: string, ms?: number) => void;
}) {
  const [folderPath, setFolderPath] = useState("D:\\闪念数据");
  const [openPath, setOpenPath] = useState("");
  const [loginAccount, setLoginAccount] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  /* P1-3 模拟：没有真实文件系统时，用这里指定待打开文件夹里的内容，走 D41 三条分支 */
  const [simKind, setSimKind] = useState<FolderKind>("shimmer");
  const [openConfirm, setOpenConfirm] = useState<null | "empty" | "foreign">(null);

  const cleanPath = folderPath.replace(/[\\/]+$/, "");
  const actualFolder = cleanPath ? `${cleanPath}\\${accountName}` : "";
  const openTarget = normalizePath(openPath);

  /* P1-3：打开已有文件夹的三条分支（D41） */
  const handleOpenExisting = () => {
    if (!openTarget) {
      showToast("先选一个存放位置（已经填了默认路径）");
      return;
    }
    if (simKind === "shimmer") {
      onFolderReady({
        path: openTarget,
        kind: "shimmer",
        accountName: folderNameOf(openTarget) || accountName,
        avatar: null,
        nutstoreAccount: null,
      });
      showToast("已打开所选文件夹里的数据");
    } else if (simKind === "empty") {
      setOpenConfirm("empty");
    } else {
      setOpenConfirm("foreign");
    }
  };

  if (boot.page === "welcome") {
    return (
      <div className="boot-page boot-welcome">
        <div className="boot-brand">
          <BrandLogo size={32} />
          <span className="boot-brand-text">闪念</span>
        </div>
        <BootHero title="欢迎使用闪念" sub="选择数据存放方式，开始使用。" variant="welcome">
          <div className="boot-hero-wm">
            <BrandLogo size={242} />
          </div>
        </BootHero>
        <div className="boot-group-title">选择一种方式</div>
        <BootOption
          icon="cloudUp"
          title="从坚果云同步"
          sub="换了设备？登录后同步已有数据"
          onClick={() => onNavigate({ page: "login", from: "welcome" })}
        />
        <BootOption
          icon="folder"
          title="数据存本地"
          sub="新建或打开已有的数据文件夹"
          onClick={() => onNavigate({ page: "local" })}
        />
        <BootInfo title="文件夹与账号" text="每个文件夹绑定一套头像、用户名和坚果云账号。底栏显示当前文件夹对应的身份。" />
      </div>
    );
  }

  if (boot.page === "local") {
    return (
      <div className="boot-page">
        <BootTopBar title="数据位置" onBack={() => onNavigate({ page: "welcome" })} />
        <BootHero title="数据存本地" sub="数据保存在这台设备的文件夹里，不联网也能使用。" />
        <div className="boot-group-title">选择数据文件夹</div>
        <BootOption
          icon="folderPlus"
          title="新建数据文件夹"
          sub="首次使用，选一个文件夹保存数据"
          onClick={() => onNavigate({ page: "newFolder", from: "local" })}
        />
        <BootOption
          icon="folderOpen"
          title="打开已有的数据文件夹"
          sub="选中存有闪念数据的文件夹"
          onClick={() => onNavigate({ page: "openExisting", from: "local" })}
        />
        <BootInfo title="文件夹与账号" text="打开哪个文件夹，就使用它绑定的头像、用户名和坚果云账号。" />
      </div>
    );
  }

  if (boot.page === "newFolder") {
    return (
      <div className="boot-page">
        <BootTopBar
          title="新建数据文件夹"
          onBack={() => {
            if (boot.from === "switch") onReopenSwitch();
            else if (boot.from === "recovery") onBackToRecovery();
            else onNavigate({ page: "local" });
          }}
        />
        <BootHero title="新建数据文件夹" sub="便签、笔记和录音保存在本机，离线也能用。" align="left" variant="new">
          <div className="boot-hero-tile">
            <FigIcon name="settings-recording-folder" />
          </div>
        </BootHero>
        <label className="boot-field-title" htmlFor="new-folder-path">
          选择存储位置
        </label>
        <input
          id="new-folder-path"
          className="boot-input"
          type="text"
          value={folderPath}
          onChange={(e) => setFolderPath(e.target.value)}
        />
        <div className="boot-preview">
          <div className="boot-preview-title">实际文件夹</div>
          <div className="boot-preview-value">{actualFolder || "—"}</div>
          <div className="boot-preview-note">将在所选位置下按账户名创建文件夹。</div>
        </div>
        <div className="boot-list-title">文件夹中保存的内容</div>
        <div className="boot-list">
          {["账户头像", "便签", "笔记", "录音信息", "图片", "坚果云账号（如云端同步）"].map((x) => (
            <div className="boot-list-item" key={x}>
              {x}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn-primary boot-primary"
          onClick={() => {
            if (!cleanPath) {
              showToast("先选一个存放位置（已经填了默认路径）");
              return;
            }
            /* P1-2/P1-5：新建文件夹即绑定一套新身份（当前用户名作文件夹名，头像与坚果云账号从空开始） */
            onFolderReady({
              path: actualFolder,
              kind: "shimmer",
              accountName,
              avatar: null,
              nutstoreAccount: null,
            });
            showToast(`开始使用：数据存在 ${actualFolder}，登录坚果云在底部头像菜单里`);
          }}
        >
          开始使用
        </button>
        <div className="boot-bottom-note">
          每个文件夹绑定一套头像、用户名和坚果云账号，可在底栏头像菜单中管理坚果云。
        </div>
      </div>
    );
  }

  if (boot.page === "openExisting") {
    return (
      <div className="boot-page">
        <BootTopBar
          title="打开已有的数据文件夹"
          onBack={() => {
            if (boot.from === "recovery") onBackToRecovery();
            else onNavigate({ page: "local" });
          }}
        />
        <BootHero title="打开已有的数据文件夹" sub="选中存有闪念数据的文件夹" align="left" />
        <label className="boot-field-title" htmlFor="open-folder-path">
          选择文件夹
        </label>
        <input
          id="open-folder-path"
          className="boot-input"
          type="text"
          value={openPath}
          placeholder="D:\闪念数据\小朱"
          onChange={(e) => setOpenPath(e.target.value)}
        />
        <div className="boot-preview">
          <div className="boot-preview-title">实际文件夹</div>
          <div className="boot-preview-value">{openPath || "—"}</div>
        </div>
        <div className="sim-box">
          <div className="sim-title">模拟：这个文件夹里有什么（开发调试）</div>
          <div className="sim-options">
            {(
              [
                ["shimmer", "含闪念数据"],
                ["empty", "空文件夹"],
                ["foreign", "有其他内容"],
              ] as [FolderKind, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`sim-option${simKind === k ? " selected" : ""}`}
                onClick={() => setSimKind(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="sim-note">
            没有真实文件系统时，用这里指定文件夹内容来走 D41 的三条分支；正式版改为真实读取文件夹（见 stage1-breakdown.md P1
            记录）。
          </div>
        </div>
        <button type="button" className="btn-primary boot-primary" onClick={handleOpenExisting}>
          打开
        </button>
        {openConfirm === "empty" ? (
          <Modal onClose={() => setOpenConfirm(null)}>
            <div className="confirm-title">这个文件夹是空的</div>
            <p className="confirm-text">里面还没有闪念数据，要在这里新建吗？</p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  onRegisterFolder({
                    path: openTarget,
                    kind: "empty",
                    accountName: folderNameOf(openTarget) || accountName,
                    avatar: null,
                    nutstoreAccount: null,
                  });
                  setOpenConfirm(null);
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setOpenConfirm(null);
                  onFolderReady({
                    path: openTarget,
                    kind: "shimmer",
                    accountName: folderNameOf(openTarget) || accountName,
                    avatar: null,
                    nutstoreAccount: null,
                  });
                  showToast("已在这里新建闪念数据");
                }}
              >
                在这里新建
              </button>
            </div>
          </Modal>
        ) : null}
        {openConfirm === "foreign" ? (
          <Modal onClose={() => setOpenConfirm(null)}>
            <div className="confirm-title">很可能选错了文件夹</div>
            <p className="confirm-text">这个文件夹里有别的内容，没有闪念数据。请重新选择。</p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onRegisterFolder({
                    path: openTarget,
                    kind: "foreign",
                    accountName: folderNameOf(openTarget) || accountName,
                    avatar: null,
                    nutstoreAccount: null,
                  });
                  setOpenConfirm(null);
                }}
              >
                重新选择
              </button>
            </div>
          </Modal>
        ) : null}
      </div>
    );
  }

  /* P1-4：目录恢复页（D41）——绑定的数据文件夹找不到了，或数据文件损坏了，都进这一页 */
  if (boot.page === "recovery") {
    const lost = activeFolder ?? "—";
    const isCorrupt = boot.reason === "corrupt";
    return (
      <div className="boot-page">
        <BootTopBar title={isCorrupt ? "数据文件损坏" : "找不到数据文件夹"} />
        <BootHero
          title={isCorrupt ? "数据文件损坏" : "找不到数据文件夹"}
          sub={
            isCorrupt
              ? "这个文件夹里的数据文件损坏了，无法读取。先不要新建，试试重新定位到原来的文件夹。"
              : "闪念找不到绑定的数据文件夹了，可能是被删除、改名、移走，或者所在的盘被拔掉了。"
          }
          align="left"
          variant="new"
        />
        <div className="boot-preview">
          <div className="boot-preview-title">{isCorrupt ? "损坏的数据所在文件夹" : "找不到的文件夹"}</div>
          <div className="boot-preview-value">{lost}</div>
        </div>
        <div className="boot-group-title">选择一种方式恢复</div>
        <BootOption
          title="重新定位"
          sub="找到改名或移走后的文件夹，恢复使用"
          onClick={() => onNavigate({ page: "openExisting", from: "recovery" })}
        />
        <BootOption
          title="新建数据文件夹"
          sub="原来的找不回来了，在新位置重新开始"
          onClick={() => onNavigate({ page: "newFolder", from: "recovery" })}
        />
        <BootOption
          title="打开已有的数据文件夹"
          sub="选中存有闪念数据的文件夹"
          onClick={() => onNavigate({ page: "openExisting", from: "recovery" })}
        />
        <BootInfo title="不会悄悄新建" text="闪念不会在你没确认的情况下新建空文件夹，原来的数据还在原来的位置。" />
      </div>
    );
  }

  /* login */
  return (
    <div className="boot-page">
      <BootTopBar
        title="登录同步账号"
        onBack={() => {
          if (boot.from === "menu") onBackToMain();
          else onNavigate({ page: "welcome" });
        }}
      />
      <BootHero title="登录坚果云" sub="登录后同步已有数据，也可以跳过。" align="left" variant="login">
        <NutstoreLogo />
      </BootHero>
      <div className="login-field">
        <label className="login-label" htmlFor="login-account">
          账号
        </label>
        <input
          id="login-account"
          className="boot-input login-input"
          type="text"
          value={loginAccount}
          placeholder="邮箱或手机号"
          onChange={(e) => setLoginAccount(e.target.value)}
        />
        <button
          type="button"
          className="login-register"
          onClick={() => showToast("去坚果云官网注册")}
        >
          注册
        </button>
      </div>
      <div className="login-field">
        <label className="login-label" htmlFor="login-password">
          应用密码
        </label>
        <input
          id="login-password"
          className="boot-input login-input"
          type="password"
          value={loginPassword}
          placeholder="坚果云生成的应用密码"
          onChange={(e) => setLoginPassword(e.target.value)}
        />
      </div>
      <div className="login-tip">
        请在坚果云「账号安全」中生成应用密码，应用密码与坚果云登录密码不同。
      </div>
      <button
        type="button"
        className="btn-primary boot-primary"
        onClick={() => onLoginAttempt(loginAccount.trim(), loginPassword)}
      >
        登录
      </button>
      <button type="button" className="login-skip" onClick={onEnterMain}>
        先不登录
      </button>
    </div>
  );
}

/* ---------- 设置 ---------- */
function CloseIcon() {
  return <FigIcon name="window-close" />;
}

function SetRow({
  icon,
  title,
  sub,
  value,
  expanded,
  onToggle,
  children,
}: {
  icon: string;
  title: string;
  sub: string;
  value?: string;
  expanded: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="set-row-wrap">
      <button type="button" className="set-row" onClick={onToggle}>
        <span className="set-icon">
          <FigIcon name={icon} />
        </span>
        <span className="set-texts">
          <span className="set-title">{title}</span>
          <span className="set-sub">{sub}</span>
        </span>
        {value ? <span className="set-value">{value}</span> : null}
        <span className={`set-chevron${expanded ? " open" : ""}`}>
          <Chevron dir="down" />
        </span>
      </button>
      {expanded && children ? <div className="set-detail">{children}</div> : null}
    </div>
  );
}

function SetOption({
  label,
  hint,
  selected,
  onClick,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`set-option${selected ? " selected" : ""}`} onClick={onClick}>
      <span className="set-option-label">{label}</span>
      {hint ? <span className="set-option-hint">{hint}</span> : null}
      {selected ? <span className="set-option-check">✓</span> : null}
    </button>
  );
}

const REVIEW_OPTIONS = [
  { id: "weekly", label: "每周" },
  { id: "monthly", label: "每月" },
  { id: "quarterly", label: "每季度" },
];

interface OnlineEngine {
  apiUrl: string;
  modelId: string;
  apiKey: string;
}

function SettingsPage({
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
  accountName,
  onOpenSwitch,
  onClose,
  showToast,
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
  accountName: string;
  onOpenSwitch: () => void;
  onClose: () => void;
  showToast: (text: string, ms?: number) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [capturing, setCapturing] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chosenFile, setChosenFile] = useState("");
  const [importTarget, setImportTarget] = useState<"memos" | "notes">("memos");
  const [editingFolder, setEditingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState(recFolder);

  const toggle = (id: string) => setExpanded((cur) => (cur === id ? null : id));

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
      <div className="settings-header">
        <h1 style={{ margin: "0 auto" }}>设置</h1>
        <button type="button" className="settings-close" aria-label="关闭设置" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="settings-body">
        <div className="set-group-title">通用</div>

        <SetRow
          icon="settings-review"
          title="回顾推送频率"
          sub="定期回看旧便签"
          value={reviewLabel}
          expanded={expanded === "review"}
          onToggle={() => toggle("review")}
        >
          {REVIEW_OPTIONS.map((o) => (
            <SetOption
              key={o.id}
              label={o.label}
              selected={reviewFreq === o.id}
              onClick={() => onReviewFreq(o.id)}
            />
          ))}
        </SetRow>

        <SetRow
          icon="settings-theme"
          title="外观主题"
          sub="6 套配色 · 点开切换"
          value={themeLabel}
          expanded={expanded === "theme"}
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
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </SetRow>

        <SetRow
          icon="settings-fontsize"
          title="字号"
          sub="小 / 标准 / 大 三档"
          value={fontLabel}
          expanded={expanded === "fontsize"}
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
          expanded={expanded === "shortcuts"}
          onToggle={() => toggle("shortcuts")}
        >
          {(["全局", "应用内"] as const).map((g) => (
            <div key={g} className="shortcut-group">
              <div className="shortcut-group-title">
                {g === "全局" ? "全局 · 闪念在后台 / 靠边隐藏时也能用" : "应用内 · 闪念打开时用"}
              </div>
              {SHORTCUT_ROWS.filter((r) => r.group === g).map((r) => (
                <div className="shortcut-row" key={r.id}>
                  <span className="shortcut-desc">{r.desc}</span>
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

        <div className="set-group-title">文件</div>

        <SetRow
          icon="settings-export"
          title="导出数据"
          sub="选范围 · 导出为 Markdown"
          expanded={expanded === "export"}
          onToggle={() => toggle("export")}
        >
          <SetOption label="全部内容" selected={false} onClick={() => showToast("没有内容可以导出")} />
          <SetOption label="仅便签" selected={false} onClick={() => showToast("没有内容可以导出")} />
          <SetOption label="仅笔记" selected={false} onClick={() => showToast("没有内容可以导出")} />
          <p className="engine-note">一起导出合成一个文件。</p>
        </SetRow>

        <SetRow
          icon="settings-import"
          title="导入数据"
          sub="选文件 · 选导入到便签或笔记"
          expanded={expanded === "import"}
          onToggle={() => toggle("import")}
        >
          <input
            type="file"
            ref={fileInputRef}
            hidden
            accept=".md,.txt,.docx"
            onChange={(e) => setChosenFile(e.target.files?.[0]?.name ?? "")}
          />
          <button type="button" className="btn-ghost" onClick={() => fileInputRef.current?.click()}>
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
        </SetRow>

        <SetRow
          icon="settings-recording-folder"
          title="录音文件位置"
          sub={recFolder}
          expanded={expanded === "recFolder"}
          onToggle={() => toggle("recFolder")}
        >
          <div className="recfolder-current">当前路径 {recFolder}</div>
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
            <div className="engine-actions">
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

        <SetRow
          icon="avatar-person"
          title="切换本地账号"
          sub="换一个本地数据文件夹"
          value={accountName}
          expanded={false}
          onToggle={onOpenSwitch}
        />

        <div className="set-group-title">录音</div>

        <SetRow
          icon="settings-transcription"
          title="转写引擎"
          sub="在线 / 本地二选一 · 点开配置和测试"
          value={engineDefault === "local" ? "本地模型" : "在线模型"}
          expanded={expanded === "transcription"}
          onToggle={() => toggle("transcription")}
        >
          <div className={`engine-card${engineDefault === "online" ? " selected" : ""}`}>
            <div className="engine-head">
              <span className="engine-title">在线语音识别</span>
              <span className="engine-badge">当前模型：doubao-asr-2.0</span>
            </div>
            <p className="engine-note">选在线会上传录音。</p>
            <label className="engine-field">
              <span>API 地址</span>
              <input
                type="text"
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
          value="在线大模型"
          expanded={expanded === "summary"}
          onToggle={() => toggle("summary")}
        >
          <div className="engine-card selected">
            <div className="engine-head">
              <span className="engine-title">在线大模型</span>
              <span className="engine-badge">当前模型：doubao-seed-1.6</span>
            </div>
            <p className="engine-note">只用在线，不接本地。</p>
            <label className="engine-field">
              <span>API 地址</span>
              <input
                type="text"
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

        <SetRow
          icon="settings-mic"
          title="麦克风"
          sub="录音用哪个"
          value={deviceLabel(MIC_OPTIONS, mic)}
          expanded={expanded === "mic"}
          onToggle={() => toggle("mic")}
        >
          <select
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
        </SetRow>

        <SetRow
          icon="settings-speaker"
          title="播放设备"
          sub="扬声器 / 耳机"
          value={deviceLabel(SPEAKER_OPTIONS, speaker)}
          expanded={expanded === "speaker"}
          onToggle={() => toggle("speaker")}
        >
          <select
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
        </SetRow>
      </div>
    </div>
  );
}

/* ---------- 各页内容区（P0：全部为空态，不编造内容） ---------- */
function CountBar({ label, onExport }: { label: string; onExport?: () => void }) {
  return (
    <div className="count-bar">
      <span>{label}</span>
      {onExport ? (
        <button type="button" className="count-export" title="导出" aria-label="导出" onClick={onExport}>
          <FigIcon name="export" />
        </button>
      ) : null}
    </div>
  );
}

function EmptyCard({ text }: { text: string }) {
  return <div className="empty-card">{text}</div>;
}

function NewsContent({
  sub,
  domain,
  onDomain,
  region,
  onRegion,
  showToast,
}: {
  sub: string;
  domain: string | null;
  onDomain: (id: string | null) => void;
  region: "asia" | "europe";
  onRegion: (v: "asia" | "europe") => void;
  showToast: (text: string, ms?: number) => void;
}) {
  if (sub === "hot") {
    return (
      <div className="news-page">
        <div className="news-hot-bar">
          <select
            className="device-select news-region"
            value={region}
            onChange={(e) => onRegion(e.target.value as "asia" | "europe")}
            aria-label="地区"
          >
            <option value="asia">亚洲</option>
            <option value="europe">欧美</option>
          </select>
        </div>
        <div className="news-group-title">应用需求</div>
        <div className="news-group-title">购物需求</div>
        <div className="news-error">
          <p>没拉到榜单，也没有缓存可显示。</p>
          <button type="button" className="btn-ghost" onClick={() => showToast("来源暂不可用")}>
            重试
          </button>
        </div>
      </div>
    );
  }
  if (sub === "model") {
    return (
      <div className="news-page">
        <div className="news-error">
          <p>没拉到模型资讯，也没有缓存可显示。</p>
          <button type="button" className="btn-ghost" onClick={() => showToast("来源暂不可用")}>
            重试
          </button>
        </div>
      </div>
    );
  }
  if (domain) {
    const dir = NEWS_DIRS.find((d) => d.id === domain);
    return (
      <div className="news-page">
        <div className="news-domain-head">
          <button type="button" className="news-back" aria-label="返回" onClick={() => onDomain(null)}>
            <Chevron dir="left" />
          </button>
          <span className="news-domain-title">{dir ? dir.list : ""} · 0 条</span>
        </div>
        <div className="news-status">暂无新内容</div>
      </div>
    );
  }
  return (
    <div className="news-page">
      {NEWS_DIRS.map((d) => (
        <button key={d.id} type="button" className="news-dir-card" onClick={() => onDomain(d.id)}>
          <span>{d.card}</span>
          <span className="news-dir-chevron">
            <Chevron dir="right" />
          </span>
        </button>
      ))}
      <div className="news-status">暂无新内容</div>
    </div>
  );
}

function TabContent({
  tab,
  sub,
  onSub,
  onExport,
  showToast,
  mic,
  onMic,
}: {
  tab: TabId;
  sub: string;
  onSub: (id: string) => void;
  onExport: () => void;
  showToast: (text: string, ms?: number) => void;
  mic: string;
  onMic: (v: string) => void;
}) {
  const [memoTitle, setMemoTitle] = useState("");
  const [memoLines, setMemoLines] = useState<{ done: boolean; text: string }[]>([{ done: false, text: "" }]);
  const [noteTitle, setNoteTitle] = useState("");
  const noteBodyRef = useRef<HTMLDivElement>(null);
  const [recPaused, setRecPaused] = useState(false);
  const [newsDomain, setNewsDomain] = useState<string | null>(null);
  const [hotRegion, setHotRegion] = useState<"asia" | "europe">("asia");

  useEffect(() => {
    setNewsDomain(null);
  }, [sub]);

  const exec = (cmd: string, value?: string) => {
    noteBodyRef.current?.focus();
    document.execCommand(cmd, false, value);
  };
  const onNoteKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && (e.key === "s" || e.key === "S")) {
      e.preventDefault();
      showToast("已保存");
    }
  };

  const subnav = SUBNAV[tab];
  const countLabel = COUNT_LABEL[tab][sub] ?? "";
  const emptyText = EMPTY_TEXT[tab][sub] ?? "";

  return (
    <div className="tab-content">
      <div className={tab === "notes" || tab === "news" ? "subnav subnav--3" : "subnav"}>
        {subnav.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`sub-capsule${sub === s.id ? " selected" : ""}${s.muted ? " muted" : ""}`}
            title={s.title}
            aria-label={s.title}
            aria-pressed={sub === s.id}
            onClick={() => onSub(s.id)}
          >
            <FigIcon name={s.icon} />
          </button>
        ))}
      </div>

      {tab === "memos" && sub === "new" ? (
        <div className="new-panel">
          <div className="new-panel-head">
            <input
              className="new-panel-title"
              type="text"
              value={memoTitle}
              placeholder="标题"
              onChange={(e) => setMemoTitle(e.target.value)}
            />
            <button type="button" className="collapse-btn" aria-label="收起" onClick={() => onSub("new")}>
              <Chevron dir="up" />
            </button>
          </div>
          <div className="memo-lines">
            {memoLines.map((line, i) => (
              <div className="memo-line" key={i}>
                <button
                  type="button"
                  className={`memo-check${line.done ? " done" : ""}`}
                  aria-label={line.done ? "取消完成" : "完成"}
                  onClick={() =>
                    setMemoLines((ls) => ls.map((l, j) => (j === i ? { ...l, done: !l.done } : l)))
                  }
                >
                  {line.done ? "✓" : ""}
                </button>
                <input
                  type="text"
                  value={line.text}
                  placeholder="待办事项"
                  className={line.done ? "done" : ""}
                  onChange={(e) =>
                    setMemoLines((ls) => ls.map((l, j) => (j === i ? { ...l, text: e.target.value } : l)))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setMemoLines((ls) => {
                        const next = [...ls];
                        next.splice(i + 1, 0, { done: false, text: "" });
                        return next;
                      });
                    }
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      ) : tab === "notes" && sub === "new" ? (
        <div className="new-panel">
          <div className="new-panel-head">
            <input
              className="new-panel-title"
              type="text"
              value={noteTitle}
              placeholder="标题"
              onChange={(e) => setNoteTitle(e.target.value)}
              onKeyDown={onNoteKeyDown}
            />
            <button type="button" className="collapse-btn" aria-label="收起" onClick={() => onSub("new")}>
              <Chevron dir="up" />
            </button>
          </div>
          <div className="note-toolbar">
            <button type="button" title="标题" onClick={() => exec("formatBlock", "h2")}>
              H
            </button>
            <button type="button" title="加粗" onClick={() => exec("bold")}>
              <b>B</b>
            </button>
            <button type="button" title="斜体" onClick={() => exec("italic")}>
              <i>I</i>
            </button>
            <button type="button" title="列表" onClick={() => exec("insertUnorderedList")}>
              •
            </button>
          </div>
          <div
            ref={noteBodyRef}
            className="note-body"
            contentEditable
            suppressContentEditableWarning
            onKeyDown={onNoteKeyDown}
            data-placeholder="输入正文"
          />
        </div>
      ) : tab === "recording" && sub === "mic" ? (
        <div className="rec-panel">
          <div className="rec-timer">00:00</div>
          <svg className="rec-wave" viewBox="0 0 280 48" aria-hidden="true">
            <path d="M0 24 C15 24 20 14 30 24 S50 34 60 24 80 14 90 24 110 34 120 24 140 14 150 24 170 34 180 24 200 14 210 24 230 34 240 24 260 14 270 24 L280 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <select
            className="device-select rec-mic"
            value={mic}
            aria-label="麦克风"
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
          <div className="rec-actions">
            <button type="button" className="btn-ghost" onClick={() => setRecPaused((v) => !v)}>
              {recPaused ? "继续" : "暂停"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => showToast("录音功能在 P4 接入")}>
              停止
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                onSub("mic");
                showToast("已取消，这段录音没有保存");
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : tab === "news" ? (
        <NewsContent
          sub={sub}
          domain={newsDomain}
          onDomain={setNewsDomain}
          region={hotRegion}
          onRegion={setHotRegion}
          showToast={showToast}
        />
      ) : (
        <>
          {countLabel ? (
            <CountBar
              label={countLabel}
              onExport={tab === "memos" || tab === "notes" ? onExport : undefined}
            />
          ) : null}
          {emptyText ? <EmptyCard text={emptyText} /> : null}
        </>
      )}
    </div>
  );
}

/* ---------- 主应用 ---------- */
/* ---------- 手动拖动窗口 ---------- */
/* startDragging / data-tauri-drag-region 在用户 Windows 上不生效，
   改用手动拖动：按下记下窗口位置与鼠标屏坐标，移动时按差值调窗口位置。
   用 LogicalPosition + scaleFactor 处理高分屏缩放。 */
async function beginManualDrag(e: React.MouseEvent) {
  if ((e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
  const win = getCurrentWindow();
  try {
    const scale = await win.scaleFactor();
    const pos = await win.outerPosition();
    const startX = pos.x / scale;
    const startY = pos.y / scale;
    const startMouseX = e.screenX;
    const startMouseY = e.screenY;
    const onMove = (ev: MouseEvent) => {
      const nx = startX + (ev.screenX - startMouseX);
      const ny = startY + (ev.screenY - startMouseY);
      win.setPosition(new LogicalPosition(nx, ny)).catch(() => {});
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  } catch {
    // 手动拖动也起不来时不做任何事，窗口留在原地。
  }
}

export default function App() {
  const [theme, setTheme] = useStored("shimmer.theme", "starlit_purple_blue");
  const [fontSize, setFontSize] = useStored("shimmer.fontSize", "standard");
  const [, setBooted] = useStored("shimmer.booted", false);
  /* P1-6 / P1-4：启动时决定去向——没完成过启动进欢迎页；绑定的文件夹丢了或数据坏了进恢复页；否则回主界面（读 shimmer.lastTab） */
  const [boot, setBoot] = useState<BootState | null>(() => {
    if (!readStored("shimmer.booted", false)) return { page: "welcome" };
    const active = readStored<string | null>("shimmer.activeFolder", null);
    if (active && readStored("shimmer.folderMissing", false)) return { page: "recovery", reason: "missing" };
    if (active && readStored("shimmer.dataCorrupt", false)) return { page: "recovery", reason: "corrupt" };
    return null;
  });
  const [recoveryReason, setRecoveryReason] = useState<"missing" | "corrupt">(() => {
    if (readStored("shimmer.folderMissing", false)) return "missing";
    if (readStored("shimmer.dataCorrupt", false)) return "corrupt";
    return "missing";
  });
  /* P1：数据目录与三者绑定（localStorage 模拟；真实文件系统待接，见 stage1-breakdown.md P1 记录） */
  const [folders, setFolders] = useStored<Record<string, FolderRecord>>("shimmer.folders", {});
  const [activeFolder, setActiveFolder] = useStored<string | null>("shimmer.activeFolder", null);
  const [, setFolderMissing] = useStored("shimmer.folderMissing", false);
  const [, setDataCorrupt] = useStored("shimmer.dataCorrupt", false);
  const [nutstoreAccount, setNutstoreAccount] = useStored<string | null>("shimmer.nutstoreAccount", null);
  const [tab, setTab] = useStored<TabId>("shimmer.lastTab", "memos");
  const [subByTab, setSubByTab] = useStored<Record<TabId, string>>("shimmer.lastSub", {
    memos: "",
    notes: "",
    recording: "",
    news: "interest",
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((text: string, ms = 2200) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const [bbMessage, setBbMessage] = useState<BbMessage | null>(null);
  const [loggedIn, setLoggedIn] = useStored("shimmer.loggedIn", false);
  const [accountName, setAccountName] = useStored("shimmer.accountName", "小朱");
  const [avatarDataUrl, setAvatarDataUrl] = useStored<string | null>("shimmer.avatar", null);
  const [reviewFreq, setReviewFreq] = useStored("shimmer.reviewFreq", "weekly");
  const [shortcuts, setShortcuts] = useStored<Record<string, string>>(
    "shimmer.shortcuts",
    SHORTCUT_DEFAULTS,
  );
  const [engineDefault, setEngineDefault] = useStored<"online" | "local">(
    "shimmer.engineDefault",
    "local",
  );
  const [onlineAsr, setOnlineAsr] = useStored<OnlineEngine>("shimmer.onlineAsr", {
    apiUrl: "https://ark.cn-beijing.volces.com/api/v3/audio",
    modelId: "doubao-asr-2.0",
    apiKey: "",
  });
  const [summary, setSummary] = useStored<OnlineEngine>("shimmer.summary", {
    apiUrl: "https://ark.cn-beijing.volces.com/api/v3/chat",
    modelId: "doubao-seed-1.6",
    apiKey: "",
  });
  const [summaryDefault, setSummaryDefault] = useStored("shimmer.summaryDefault", false);
  const [mic, setMic] = useStored("shimmer.mic", "mic-array");
  const [speaker, setSpeaker] = useStored("shimmer.speaker", "spk-realtek");
  const [recFolder, setRecFolder] = useStored("shimmer.recFolder", "数据文件夹 / recordings");

  const [dialog, setDialog] = useState<
    null | "rename" | "avatar" | "switch" | "switchConfirm" | "logout" | "logoutAccount"
  >(null);
  const [switchPending, setSwitchPending] = useState<string | null>(null);
  const [pendingNutstore, setPendingNutstore] = useState("");
  const [renameName, setRenameName] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [syncing, setSyncing] = useState(false);
  const [noCloud, setNoCloud] = useState(false);

  /* 进入主界面即显示欢迎语（滑入、停 15 秒、滑走；P0 每打开一次都显示，P9 接真实消息队列） */
  useEffect(() => {
    if (boot === null) {
      setBbMessage({ text: "欢迎使用闪念", emoji: "👋", key: Date.now() });
    } else {
      setBbMessage(null);
    }
  }, [boot]);

  useEffect(() => {
    getCurrentWindow().isMaximized().then(setMaximized).catch(() => undefined);
  }, []);

  const enterMain = useCallback(() => {
    setBooted(true);
    setBoot(null);
    setSettingsOpen(false);
  }, [setBooted]);

  /* P1-5 三者绑定：绑定一个文件夹 = 登记它 + 设为当前 + 应用它绑定的头像/用户名/坚果云账号 + 清掉丢失/损坏标记。
   * 已登记过的闪念文件夹以登记的身份为准（新建时传进来的空身份不覆盖已有身份）。 */
  const bindFolder = useCallback(
    (rec: FolderRecord) => {
      const stored = folders[rec.path];
      const finalRec = stored && stored.kind === "shimmer" ? stored : rec;
      setFolders({ ...folders, [finalRec.path]: finalRec });
      setActiveFolder(finalRec.path);
      setAccountName(finalRec.accountName);
      setAvatarDataUrl(finalRec.avatar);
      setNutstoreAccount(finalRec.nutstoreAccount);
      setLoggedIn(!!finalRec.nutstoreAccount);
      setFolderMissing(false);
      setDataCorrupt(false);
    },
    [
      folders,
      setFolders,
      setActiveFolder,
      setAccountName,
      setAvatarDataUrl,
      setNutstoreAccount,
      setLoggedIn,
      setFolderMissing,
      setDataCorrupt,
    ],
  );

  /* 只登记文件夹内容判定结果（P1-3 空/有别的内容分支），不绑定、不进主界面 */
  const registerFolder = useCallback(
    (rec: FolderRecord) => {
      setFolders({ ...folders, [rec.path]: rec });
    },
    [folders, setFolders],
  );

  /* 文件夹就绪（新建 / 打开已有 / 恢复定位成功）：绑定后进主界面；P1-6 由 shimmer.lastTab 恢复上次 tab */
  const handleFolderReady = useCallback(
    (rec: FolderRecord) => {
      bindFolder(rec);
      enterMain();
    },
    [bindFolder, enterMain],
  );

  const goRecovery = useCallback((reason: "missing" | "corrupt") => {
    setRecoveryReason(reason);
    setBoot({ page: "recovery", reason });
  }, []);

  /* 打开切换本地账号弹窗：本机已有账号按登记的文件夹列出；旧状态下当前文件夹未登记时先补登记 */
  const openSwitch = useCallback(() => {
    if (activeFolder && !folders[activeFolder]) {
      setFolders({
        ...folders,
        [activeFolder]: {
          path: activeFolder,
          kind: "shimmer",
          accountName,
          avatar: avatarDataUrl,
          nutstoreAccount,
        },
      });
    }
    setSwitchPending(activeFolder);
    setDialog("switch");
  }, [activeFolder, folders, setFolders, accountName, avatarDataUrl, nutstoreAccount]);

  /* P1-5：确认切换后才一起换三者 */
  const applySwitch = () => {
    const target = switchPending;
    setDialog(null);
    if (!target || target === activeFolder) return;
    const rec = folders[target];
    if (!rec) return;
    bindFolder(rec);
    showToast(`已切换到「${rec.accountName}」：头像、用户名和坚果云账号一起换过来了`);
  };

  const switchTab = useCallback(
    (id: TabId) => {
      setTab(id);
      setSettingsOpen(false);
    },
    [setTab],
  );

  const onSub = (id: string) => {
    const cur = subByTab[tab];
    const next = cur === id ? (tab === "news" ? "interest" : "") : id;
    setSubByTab({ ...subByTab, [tab]: next });
  };

  const togglePin = async () => {
    const w = getCurrentWindow();
    const next = !pinned;
    /* 先改按钮状态再调系统接口：接口在个别机器上抛错时按钮也不会卡在旧态；
     * 若接口真的失败，再把状态翻回去。 */
    setPinned(next);
    try {
      await w.setAlwaysOnTop(next);
      showToast(next ? "窗口已置顶" : "已取消置顶");
    } catch {
      setPinned(!next);
    }
  };

  const toggleSearch = () => {
    setSearchOpen((v) => {
      if (!v) window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return !v;
    });
  };

  /* 全局按键：切页 / 搜索 / 最小化（按当前存的快捷键匹配）；输入框里不抢 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "Escape") {
        if (dialog) {
          setDialog(null);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          setSearchQuery("");
          return;
        }
        return;
      }
      if (inField || boot) return;
      const combo = comboOf(e);
      if (!combo) return;
      const sc = (id: string) => shortcuts[id] ?? SHORTCUT_DEFAULTS[id];
      if (combo === sc("tab-memos")) {
        e.preventDefault();
        switchTab("memos");
      } else if (combo === sc("tab-notes")) {
        e.preventDefault();
        switchTab("notes");
      } else if (combo === sc("tab-recording")) {
        e.preventDefault();
        switchTab("recording");
      } else if (combo === sc("tab-news")) {
        e.preventDefault();
        switchTab("news");
      } else if (combo === sc("search")) {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if (combo === sc("minimize")) {
        e.preventDefault();
        getCurrentWindow().minimize().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boot, dialog, searchOpen, shortcuts, switchTab]);

  const handleLoginAttempt = (account: string, password: string) => {
    if (!account || !password) {
      showToast("先填坚果云账号和应用密码（演示可随便填）");
      return;
    }
    setPendingNutstore(account);
    setSyncing(true);
    window.setTimeout(() => {
      setSyncing(false);
      setNoCloud(true);
    }, 1200);
  };

  /* P1-5：退出登录只解绑坚果云账号（数据还在本地），回到欢迎页；P0 导航行为不变 */
  const exitNutstoreLogin = () => {
    setLoggedIn(false);
    setNutstoreAccount(null);
    if (activeFolder && folders[activeFolder]) {
      setFolders({ ...folders, [activeFolder]: { ...folders[activeFolder], nutstoreAccount: null } });
    }
    setBooted(false);
    setBoot({ page: "welcome" });
    setDialog(null);
  };

  /* P1-5：退出账号 = 本地与坚果云一起退出，解绑当前文件夹，回到欢迎页；登记的文件夹记录保留，下次可再选 */
  const exitAccount = () => {
    setLoggedIn(false);
    setNutstoreAccount(null);
    setActiveFolder(null);
    setFolderMissing(false);
    setDataCorrupt(false);
    setBooted(false);
    setBoot({ page: "welcome" });
    setDialog(null);
  };

  const onAvatarFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setAvatarPreview(reader.result as string);
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        setAvatarPreview(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const sub = subByTab[tab] ?? (tab === "news" ? "interest" : "");

  return (
    <div className="app-shell" data-theme={theme} data-font-size={fontSize}>
      {boot === null && (
      <header
        className="titlebar"
        onMouseDown={beginManualDrag}
      >
        <div className="brand">
          <BrandLogo size={30} />
          <span className="brand-text">闪念</span>
        </div>
        <div className="title-actions">
          {boot === null && (
            <>
              <button
                type="button"
                className="window-btn"
                onClick={toggleSearch}
                title="全局搜索"
                aria-label="全局搜索"
              >
                <FigIcon name="window-search" className="window-search-icon" />
              </button>
              <button
                type="button"
                className={`window-btn${pinned ? " pin-on" : ""}`}
                onClick={togglePin}
                title={pinned ? "取消置顶" : "置顶窗口"}
                aria-label="置顶窗口"
                aria-pressed={pinned}
              >
                <span className={`window-pin-icon${pinned ? " is-pinned" : ""}`}>
                  <FigIcon name="window-pin" />
                </span>
              </button>
              <button
                type="button"
                className="window-btn"
                onClick={() => setSettingsOpen((v) => !v)}
                title="设置"
                aria-label="设置"
                aria-pressed={settingsOpen}
              >
                <FigIcon name="window-settings" className="window-settings-icon" />
              </button>
            </>
          )}
          <button
            type="button"
            className="window-btn"
            onClick={() => getCurrentWindow().minimize()}
            title="最小化"
            aria-label="最小化"
          >
            <FigIcon name="window-minimize" className="window-sys-icon" />
          </button>
          <button
            type="button"
            className="window-btn"
            onClick={async () => {
              const w = getCurrentWindow();
              const next = !(await w.isMaximized());
              if (next) await w.maximize();
              else await w.unmaximize();
              setMaximized(next);
            }}
            title={maximized ? "还原" : "最大化"}
            aria-label={maximized ? "还原" : "最大化"}
          >
            <FigIcon name="window-maximize" className="window-sys-icon" />
          </button>
          <button
            type="button"
            className="window-btn close"
            onClick={() => getCurrentWindow().close()}
            title="关闭"
            aria-label="关闭"
          >
            <FigIcon name="window-close" className="window-sys-icon" />
          </button>
        </div>
      </header>
      )}

      {boot === null && searchOpen && (
        <SearchBar
          query={searchQuery}
          onQuery={setSearchQuery}
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery("");
          }}
          inputRef={searchInputRef}
        />
      )}

      {boot !== null ? (
        <main
          className="content-stage boot-stage"
          onMouseDown={beginManualDrag}
        >
          <BootFlow
            boot={boot}
            accountName={accountName}
            activeFolder={activeFolder}
            onNavigate={setBoot}
            onEnterMain={enterMain}
            onBackToMain={() => setBoot(null)}
            onBackToRecovery={() => goRecovery(recoveryReason)}
            onReopenSwitch={() => {
              setBoot(null);
              openSwitch();
            }}
            onFolderReady={handleFolderReady}
            onRegisterFolder={registerFolder}
            onLoginAttempt={handleLoginAttempt}
            showToast={showToast}
          />
        </main>
      ) : (
        <>
          <nav className="primary-nav">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={tab === t.id ? "active" : ""}
                onClick={() => switchTab(t.id)}
                title={t.label}
                aria-label={t.label}
                aria-pressed={tab === t.id}
              >
                <NavIcon paths={t.paths} />
              </button>
            ))}
          </nav>
          <main className="content-stage">
            {settingsOpen ? (
              <SettingsPage
                theme={theme}
                onTheme={setTheme}
                fontSize={fontSize}
                onFontSize={setFontSize}
                reviewFreq={reviewFreq}
                onReviewFreq={setReviewFreq}
                shortcuts={shortcuts}
                onShortcut={(id, combo) => setShortcuts({ ...shortcuts, [id]: combo })}
                engineDefault={engineDefault}
                onEngineDefault={setEngineDefault}
                onlineAsr={onlineAsr}
                onOnlineAsr={setOnlineAsr}
                summary={summary}
                onSummary={setSummary}
                summaryDefault={summaryDefault}
                onSummaryDefault={setSummaryDefault}
                mic={mic}
                onMic={setMic}
                speaker={speaker}
                onSpeaker={setSpeaker}
                recFolder={recFolder}
                onRecFolder={setRecFolder}
                accountName={accountName}
                onOpenSwitch={openSwitch}
                onClose={() => setSettingsOpen(false)}
                showToast={showToast}
              />
            ) : (
              <TabContent
                tab={tab}
                sub={sub}
                onSub={onSub}
                onExport={() => showToast("没有内容可以导出")}
                showToast={showToast}
                mic={mic}
                onMic={setMic}
              />
            )}
          </main>
          <BottomBar
            accountName={accountName}
            avatarDataUrl={avatarDataUrl}
            loggedIn={loggedIn}
            message={bbMessage}
            onMessageDone={() => setBbMessage(null)}
            onBell={() => showToast("暂无提醒")}
            onOpenLogin={() => setBoot({ page: "login", from: "menu" })}
            onOpenRename={() => {
              setRenameName(accountName);
              setDialog("rename");
            }}
            onOpenAvatar={() => {
              setAvatarPreview(avatarDataUrl);
              setDialog("avatar");
            }}
            onOpenSwitch={openSwitch}
            onLogout={() => setDialog("logout")}
            onLogoutAccount={() => setDialog("logoutAccount")}
          />
        </>
      )}

      {toast && (
        <div key={toast.id} className="toast">
          {toast.text}
        </div>
      )}

      {dialog === "rename" && (
        <Modal onClose={() => setDialog(null)}>
          <div className="confirm-title">修改用户名</div>
          <input
            className="boot-input modal-input"
            type="text"
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
            autoFocus
          />
          <div className="modal-actions">
            <button type="button" className="btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                const v = renameName.trim();
                if (v) {
                  setAccountName(v);
                  if (activeFolder && folders[activeFolder]) {
                    setFolders({ ...folders, [activeFolder]: { ...folders[activeFolder], accountName: v } });
                  }
                }
                setDialog(null);
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      )}

      {dialog === "avatar" && (
        <Modal onClose={() => setDialog(null)}>
          <div className="confirm-title">修改头像</div>
          <div className="avatar-preview-wrap">
            {avatarPreview ? (
              <img src={avatarPreview} alt="" className="avatar-preview" />
            ) : (
              <div className="avatar-preview empty">
                <FigIcon name="avatar-person" />
              </div>
            )}
          </div>
          <input
            type="file"
            ref={avatarFileRef}
            hidden
            accept="image/*"
            onChange={(e) => onAvatarFile(e.target.files?.[0])}
          />
          <div className="modal-actions">
            <button type="button" className="btn-ghost" onClick={() => avatarFileRef.current?.click()}>
              选择照片
            </button>
            <button type="button" className="btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!avatarPreview}
              onClick={() => {
                if (avatarPreview) {
                  setAvatarDataUrl(avatarPreview);
                  if (activeFolder && folders[activeFolder]) {
                    setFolders({
                      ...folders,
                      [activeFolder]: { ...folders[activeFolder], avatar: avatarPreview },
                    });
                  }
                }
                setDialog(null);
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      )}

      {dialog === "switch" && (
        <Modal onClose={() => setDialog(null)}>
          <div className="confirm-title">切换本地数据目录？</div>
          <div className="switch-body">
            <span className="switch-folder-icon">
              <FigIcon name="settings-recording-folder" />
            </span>
            <label className="switch-label" htmlFor="switch-account">
              本机已有账号
            </label>
            <select
              id="switch-account"
              className="device-select"
              value={switchPending ?? ""}
              onChange={(e) => setSwitchPending(e.target.value || null)}
            >
              {(() => {
                const list = Object.values(folders).filter((f) => f.kind === "shimmer");
                if (activeFolder && !folders[activeFolder]) {
                  list.unshift({
                    path: activeFolder,
                    kind: "shimmer",
                    accountName,
                    avatar: avatarDataUrl,
                    nutstoreAccount,
                  });
                }
                if (list.length === 0) {
                  return <option value="">还没有本机账号，先新建一个</option>;
                }
                return list.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.accountName}（{f.path}）
                  </option>
                ));
              })()}
            </select>
            <div className="switch-new">
              <span>本机没有记录，或想换个新位置？</span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setDialog(null);
                  setBoot({ page: "newFolder", from: "switch" });
                }}
              >
                新建
              </button>
            </div>
            <div className="sim-box">
              <div className="sim-title">模拟：数据目录异常（开发调试）</div>
              <div className="sim-note">
                没有真实文件系统时，用这里模拟启动时绑定的文件夹找不到了 / 数据文件损坏了，走恢复页。
              </div>
              <div className="sim-options">
                <button
                  type="button"
                  className="sim-option"
                  onClick={() => {
                    setFolderMissing(true);
                    setDialog(null);
                    goRecovery("missing");
                  }}
                >
                  模拟：文件夹丢失
                </button>
                <button
                  type="button"
                  className="sim-option"
                  onClick={() => {
                    setDataCorrupt(true);
                    setDialog(null);
                    goRecovery("corrupt");
                  }}
                >
                  模拟：数据文件损坏
                </button>
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                if (!switchPending || switchPending === activeFolder) {
                  setDialog(null);
                  return;
                }
                setDialog("switchConfirm");
              }}
            >
              确认切换
            </button>
          </div>
        </Modal>
      )}

      {dialog === "switchConfirm" && switchPending && folders[switchPending] ? (
        <ConfirmDialog
          title="切换本地账号？"
          text={`换到「${folders[switchPending].accountName}」后，头像、用户名和坚果云账号会一起切换为该文件夹绑定的那一套。`}
          confirmLabel="确认切换"
          onConfirm={applySwitch}
          onCancel={() => setDialog("switch")}
        />
      ) : null}

      {dialog === "logout" && (
        <ConfirmDialog
          title="退出登录？"
          text="退出后同步会停，数据还在本地"
          confirmLabel="退出登录"
          onConfirm={exitNutstoreLogin}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog === "logoutAccount" && (
        <ConfirmDialog
          title="退出账号？"
          confirmLabel="退出账号"
          onConfirm={exitAccount}
          onCancel={() => setDialog(null)}
        />
      )}

      {syncing && (
        <Modal onClose={() => undefined}>
          <div className="confirm-title">正在同步</div>
          <p className="confirm-text">从坚果云下载到这台设备</p>
          <div className="sync-progress">
            <div className="sync-progress-bar" />
          </div>
        </Modal>
      )}

      {noCloud && (
        <Modal onClose={() => undefined}>
          <div className="confirm-title">云端暂无数据</div>
          <p className="confirm-text">这个账号还没同步过闪念。先进闪念，从空的开始写。</p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setNoCloud(false);
                setLoggedIn(true);
                setNutstoreAccount(pendingNutstore || null);
                if (activeFolder && folders[activeFolder]) {
                  setFolders({
                    ...folders,
                    [activeFolder]: { ...folders[activeFolder], nutstoreAccount: pendingNutstore || null },
                  });
                }
                enterMain();
              }}
            >
              进入闪念
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
