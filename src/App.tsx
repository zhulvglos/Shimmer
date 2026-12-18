import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import "./styles/themes.css";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { TrayIcon } from "@tauri-apps/api/tray";
import { Menu } from "@tauri-apps/api/menu";
import { Image as TauriImage } from "@tauri-apps/api/image";
import { documentDir, resolveResource } from "@tauri-apps/api/path";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { FIG_ICONS } from "./icons";
import { SettingsPage } from "./SettingsPage";
import { CardsPane, exportCards, hasUnsavedNotes, noteText, unsavedNotes } from "./LocalCards";
import { INTEREST_NEWS, MODEL_NEWS } from "./demoNews";
import { RecordingPreview } from "./RecordingPreview";
import { RecordingList } from "./RecordingList";
import { SpeechConnection } from "./RecordingStorage";
import { WorkspaceFrame } from "./WorkspaceFrame";
import { useMicrophones, useRecording, DEFAULT_RECORDINGS } from "./recordings";
import { useCaptionOverlay } from "./CaptionOverlay";
import { beginWindowDrag, isMovingWindow, revealDockedWindow, setWorkspaceVisible } from "./DesktopDock";
import { BrowserCardWindows, useCardWindows } from "./CardWindows";
import { cardsSaved, cardTitle, cardStorageKey, changeCard, removeTrashedCards, readLegacyCards, useLocalCards, type LocalCard } from "./cardStore";
import { fingerprints, isDeletion, localEntries, mergeEntries, readSnapshot, syncCards, type CloudSync, type Entries, type RecordingData, type SyncFile } from "./nutstoreSync";
import { phoneSyncFile } from "./phoneSync";
import { AvatarCrop } from "./AvatarCrop";
import {
  attachFolderData, createFolderData, dataErrorMessage, flushFolderData, getFolderData, loadFolderBackup,
  openFolderData, saveFolderBackup, updateFolderData, type FolderData,
} from "./folderData";

type TabId = "memos" | "notes" | "recording" | "news";
type UnsavedEdit = { id: string; title: string; source: "note" | "new" | "float" };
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

/* ---------- 本地账号目录 ---------- */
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
export function FigIcon({ name, className }: { name: string; className?: string }) {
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

/* 恢复窗口图标（两个重叠方块；Figma 41 图标里没有，这里手画细线，与 window-maximize 同 viewBox、同描边） */
function RestoreIcon() {
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true" className="window-sys-icon">
      <path
        d="M5.625 5.625V3.125C5.625 2.43464 6.18464 1.875 6.875 1.875H11.875C12.5654 1.875 13.125 2.43464 13.125 3.125V9.375H9.375"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.15625}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.125 5.625H8.125C8.81536 5.625 9.375 6.18464 9.375 6.875V11.875C9.375 12.5654 8.81536 13.125 8.125 13.125H3.125C2.43464 13.125 1.875 12.5654 1.875 11.875V6.875C1.875 6.18464 2.43464 5.625 3.125 5.625Z"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.15625}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* 通用小 chevron（‹ › ˄ ˅，Figma 41 图标里没有方向箭头，这里手画细线） */
export function Chevron({ dir }: { dir: "left" | "right" | "up" | "down" }) {
  const d =
    dir === "left"
      ? "M15 18l-6-6 6-6"
      : dir === "right"
        ? "M9 18l6-6-6-6"
        : dir === "up"
          ? "M18 15l-6-6-6 6"
          : "M6 9l6 6 6-6";
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
  kind: "login" | "edit" | "image" | "folder" | "logout" | "cloudUp" | "folderPlus" | "folderOpen" | "key" | "ul" | "ol";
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
    key: (
      <>
        <circle cx="7.5" cy="15.5" r="4.3" />
        <path d="m10.7 12.3 9.3-9.3M15.5 7.5l2.8 2.8" />
      </>
    ),
    /* 笔记工具栏的无序 / 有序列表图标，照抄 Demo 的 ulSVG / olSVG */
    ul: (
      <>
        <circle cx="4" cy="6" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="4" cy="12" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="4" cy="18" r="1.3" fill="currentColor" stroke="none" />
        <path d="M9 6h11M9 12h11M9 18h11" />
      </>
    ),
    ol: (
      <>
        <path d="M10 6h10M10 12h10M10 18h10" />
        <path d="M4 5.5L6 4.8V8M4 11.3c.6-.9 2-1.1 2 .1 0 1-1.2 1.4-2 2.3h2.2M4 17.2c.5-.6 1.7-.7 1.9.2.1.7-.5 1.1-1.1 1.2.7.1 1.4.5 1.3 1.2-.1.9-1.5 1-2.1.3" />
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

// 左上角品牌：Figma「闪念-logo」的渐变 logo（莫比乌斯 N + 圆点，透明底）
// + “闪念”文字；效果同欢迎页左上角。
function BrandLogo({ size = 20, watermark = false }: { size?: number; watermark?: boolean }) {
  const id = useId();
  return (
    <svg viewBox="0 0 272 272" fill="none" aria-hidden="true" style={{ width: size, height: size, flex: "none" }}>

<g>
<g>
<use href={`#${id}-shape`} fill={watermark ? "currentColor" : `url(#${id}-linear)`}/>
{!watermark && <use href={`#${id}-shape`} fill={`url(#${id}-radial)`}/>}
</g>
<path d="M99.7901 71.264C106.7 71.264 112.302 65.6622 112.302 58.752C112.302 51.8418 106.7 46.24 99.7901 46.24C92.8799 46.24 87.2781 51.8418 87.2781 58.752C87.2781 65.6622 92.8799 71.264 99.7901 71.264Z" fill={watermark ? "currentColor" : `url(#${id}-dot)`}/>
</g>
<defs>
<linearGradient id={`${id}-linear`} x1="40.8" y1="187" x2="195.5" y2="173.4" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.26" stopColor="#CE8FFA"/>
<stop offset="0.43" stopColor="#8E5ED6"/>
<stop offset="0.61" stopColor="#622CEF"/>
<stop offset="0.76" stopColor="#3C36F3"/>
<stop offset="0.86" stopColor="#2456FF"/>
<stop offset="1" stopColor="#4F6BFF"/>
</linearGradient>
<radialGradient id={`${id}-radial`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(211.48 60.86) scale(78.2 126.48)">
<stop stopColor="#73D5FC"/>
<stop offset="0.27" stopColor="#4BC7FC" stopOpacity="0.960784"/>
<stop offset="0.56" stopColor="#0EA8FC" stopOpacity="0.87451"/>
<stop offset="0.83" stopColor="#008DFC" stopOpacity="0.419608"/>
<stop offset="1" stopColor="#008DFC" stopOpacity="0"/>
</radialGradient>
<linearGradient id={`${id}-dot`} x1="95.5401" y1="48.62" x2="106.42" y2="67.32" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.27" stopColor="#DFA6FC"/>
<stop offset="0.69" stopColor="#8E5ED6"/>
<stop offset="1" stopColor="#7738F2"/>
</linearGradient>
<path id={`${id}-shape`} d="M214.88 59.16C188.068 63.9608 167.379 94.0338 150.62 114.58C135.714 99.3684 121.611 77.6288 99.28 77.86C78.7746 78.591 66.4326 97.7636 57.12 113.56C44.9786 137.19 34.0986 162.421 33.32 190.74C33.4084 203.922 38.0664 220.612 54.06 220.32C82.5656 217.216 104.516 184.46 124.1 164.56L174.76 225.76C192.44 201.8 208.066 177.167 220.32 150.96C228.562 131.23 237.14 111.173 238 88.4C238.289 80.1516 236.83 72.6614 232.56 66.3C227.82 60.7376 222.112 58.6772 214.88 59.16ZM89.76 123.42L120.36 160.14C104.224 176.729 85.8398 201.001 64.6 207.4C59.6564 208.661 56.3618 203.16 56.78 198.56C58.7112 171.173 75.038 145.316 89.76 123.42ZM208.08 72.08C213.078 72.9334 214.367 76.8332 214.88 81.26C212.626 107.467 198.132 132.029 184.62 153.34L154.36 118.32C169.058 101.949 186.449 76.7312 208.08 72.08Z" fillRule="evenodd" clipRule="evenodd"/>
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
export interface DeviceOpt {
  id: string;
  label: string;
  virtual?: boolean;
}
export const MIC_OPTIONS: DeviceOpt[] = [
  { id: "default", label: "系统默认" },
  { id: "mic-array", label: "麦克风阵列 (Realtek(R) Audio)" },
  { id: "bt-mic", label: "蓝牙耳机麦克风 (AirPods Pro)" },
  { id: "usb-mic", label: "USB 麦克风 (FIFINE K688)" },
  { id: "todesk-mic", label: "麦克风 (ToDesk Virtual Audio)", virtual: true },
];
export const deviceLabel = (opts: DeviceOpt[], id: string): string => {
  const o = opts.find((x) => x.id === id);
  if (!o) return "";
  return o.virtual ? `${o.label}（虚拟）` : o.label;
};

/* ---------- 快捷指令（Demo 默认值；P0 只接通壳子里的几个：切页/搜索/最小化） ---------- */
export const SHORTCUT_DEFAULTS: Record<string, string> = {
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

/* ---------- 热点榜（Demo 原文照抄） ----------
 * 顶部三个下拉（地区 / 需求 / 榜单）的组合决定下面唯一的列表，显示前 10 名：
 * 应用需求 10 条；购物需求筛后有几条显示几条、上限 10 条，不硬凑。
 * 榜单只对应用需求有效，选购物需求时榜单下拉变灰、旁边小字「购物需求无榜单切换」。
 * 数据是 Demo 里的演示数据（免费榜亚洲前 5 是 2026-11-30 实测日本免费榜，其余演示补足）；
 * 真实 RSS 拉取在后续阶段接入，这里先用这份数据当缓存展示。 */
type HotRegion = "asia" | "europe";
type HotKind = "app" | "shop";
type HotChart = "grossing" | "free";
interface HotItem {
  n: string;
  w: string;
  demo?: boolean;
}
const HOT_DATA: Record<HotRegion, Record<"grossing" | "free" | "shop", HotItem[]>> = {
  asia: {
    grossing: [
      { n: "Monster Strike モンスト", w: "限定联动活动上线，老玩家回流付费集中" },
      { n: "原神 Genshin Impact", w: "新区域与角色池开放，抽卡支出集中" },
      { n: "Lineage M 리니지M", w: "公会战赛季开启，头部 MMO 内购走高" },
      { n: "プロジェクトセカイ Project SEKAI", w: "音乐活动与限定服装上线，粉丝付费高" },
      { n: "ウマ娘 Uma Musume", w: "新育成剧本上线，抽卡热度再起" },
      { n: "Blue Archive 블루아카이브", w: "新学生招募开启，二次元付费集中" },
      { n: "Fate/Grand Order", w: "周年活动开启，圣晶石充值高峰" },
      { n: "Pokémon GO", w: "社区日活动带动付费道具销量" },
      { n: "Roblox", w: "青少年用户增长，Robux 充值上升" },
      { n: "TikTok", w: "直播打赏与电商带货分成增长" },
    ],
    free: [
      { n: "Muse from Meta", w: "Meta 新推的 AI 助手应用，上线即冲到日本免费榜第一" },
      { n: "setlog", w: "2025 年 12 月才上架的小众社交应用，靠口碑冲进免费榜前列" },
      { n: "ChatGPT", w: "AI 助手类常青款，免费榜长期靠前" },
      { n: "Claude", w: "Anthropic 的 AI 助手，下载热度跟着话题上升" },
      { n: "Google Gemini", w: "Google 的 AI 助手，新功能上线带动下载" },
      { n: "LINE", w: "日本国民级通讯应用，免费榜长期在前列", demo: true },
      { n: "Instagram", w: "图片社交常青款，下载量稳定", demo: true },
      { n: "TikTok", w: "短视频在日本下载量稳定靠前", demo: true },
      { n: "X", w: "社交平台话题带动下载回升", demo: true },
      { n: "YouTube", w: "视频应用常驻免费榜前十", demo: true },
    ],
    shop: [
      { n: "加湿器", w: "冬季干燥，办公室小型加湿器搜索飙升" },
      { n: "무선 청소기 无线吸尘器", w: "年末促销季，家电换新搜索上涨" },
      { n: "電気毛布 电热毯", w: "降温后取暖用品搜索集中上升" },
      { n: "スキンケアセット 护肤套装", w: "年末礼盒与福袋预售带动搜索" },
      { n: "캠핑 랜턴 露营灯", w: "秋冬露营装备补货搜索上涨" },
      { n: "ワイヤレスイヤホン 无线耳机", w: "新机发布后配件搜索跟着涨" },
    ],
  },
  europe: {
    grossing: [
      { n: "TikTok", w: "直播购物与打赏收入持续居前" },
      { n: "Roblox", w: "假日季玩家活跃，Robux 充值高峰" },
      { n: "Royal Match", w: "活动与买量双推，付费稳定居前" },
      { n: "MONOPOLY GO!", w: "社交掷骰活动带动付费走高" },
      { n: "Candy Crush Saga", w: "节日活动关卡带动内购" },
      { n: "Tinder", w: "年末社交季，订阅与增值服务上升" },
      { n: "Duolingo", w: "新年学习计划预热，订阅转化上升" },
      { n: "YouTube", w: "Premium 订阅与打赏计入畅销" },
      { n: "Bumble", w: "约会应用假日季付费走高" },
      { n: "Pokémon GO", w: "线下活动带动道具付费" },
    ],
    free: [
      { n: "ChatGPT", w: "AI 助手常驻免费榜前列，下载量稳定" },
      { n: "Temu", w: "购物应用靠低价与投放保持高下载" },
      { n: "TikTok", w: "短视频常青款，下载量稳定靠前" },
      { n: "CapCut", w: "剪辑工具跟着短视频创作需求保持热度" },
      { n: "Google Gemini", w: "Google 的 AI 助手，新功能带动下载上升" },
      { n: "Instagram", w: "图片社交常青款，下载量稳定靠前", demo: true },
      { n: "WhatsApp Messenger", w: "通讯应用在欧美下载稳定", demo: true },
      { n: "Threads", w: "Meta 社交应用靠话题带动下载", demo: true },
      { n: "Spotify", w: "音乐订阅应用下载稳定", demo: true },
      { n: "Netflix", w: "年末追剧季带动下载回升", demo: true },
    ],
    shop: [
      { n: "air fryer 空气炸锅", w: "黑五促销搜索提前升温" },
      { n: "heated blanket 电热毯", w: "寒潮来临，取暖用品搜索飙升" },
      { n: "LED face mask 美容面罩", w: "节日礼物清单带动美妆仪器搜索" },
      { n: "walking pad 走步机", w: "居家办公健身小设备搜索上涨" },
      { n: "espresso machine 意式咖啡机", w: "黑五家电折扣搜索集中" },
      { n: "weighted blanket 重力毯", w: "睡眠改善话题带动搜索" },
      { n: "smart ring 智能戒指", w: "健康监测新品发布后搜索跟涨" },
    ],
  },
};
function hotRegionLabel(region: HotRegion): string {
  return region === "asia" ? "亚洲（日本 + 韩国拼榜）" : "欧美（美国 + 英国拼榜）";
}
/* 免费榜亚洲用的是日本单国榜实测，不写拼榜 */
function hotCardRegionLabel(region: HotRegion, kind: HotKind, chart: HotChart): string {
  return kind === "app" && chart === "free" && region === "asia"
    ? "亚洲（日本榜）"
    : hotRegionLabel(region);
}
function hotIsReal(region: HotRegion, kind: HotKind, chart: HotChart): boolean {
  return kind === "app" && chart === "free" && region === "asia";
}
function hotDataMark(item: HotItem, region: HotRegion, kind: HotKind, chart: HotChart): string {
  if (item.demo) return "演示数据（补足前 10 名），非实时";
  return hotIsReal(region, kind, chart)
    ? "实测数据 · 2026-11-30（App Store 日本免费榜）"
    : "演示数据，非实时";
}
function hotEvText(kind: HotKind, chart: HotChart): string {
  if (kind === "shop") return "Google Trends · 搜索热度证据";
  return chart === "free" ? "iOS 免费榜 · 下载热度证据" : "iOS 畅销榜 · 付费证据";
}
function hotEvDesc(kind: HotKind, chart: HotChart): string {
  if (kind === "shop") return "来自 Google Trends 飙升搜索，不是销量榜。";
  if (chart === "free") return "来自 App Store 免费榜，按下载量排。";
  return "来自 App Store 畅销榜，按收入排。";
}
function hotSrcText(region: HotRegion, kind: HotKind, chart: HotChart): string {
  if (kind === "shop") return "Google Trends RSS，官方免费。";
  if (chart === "free")
    return region === "asia"
      ? "App Store 日本免费榜 · 2026-11-30 实测前 5。"
      : "App Store 免费榜 RSS，官方免费。";
  return "App Store 畅销榜 RSS，官方免费。";
}
function hotItems(region: HotRegion, kind: HotKind, chart: HotChart): HotItem[] {
  if (kind === "shop") return HOT_DATA[region].shop;
  return chart === "free" ? HOT_DATA[region].free : HOT_DATA[region].grossing;
}

/* 组合键字符串（Ctrl+Alt+R / Enter 这类），供快捷指令改键与全局按键匹配用 */
export function comboOf(e: KeyboardEvent | React.KeyboardEvent): string | null {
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
function Modal({ children, onClose, className = "" }: { children: React.ReactNode; onClose: () => void; className?: string }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className={`modal-box ${className}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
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
  icon,
}: {
  title: string;
  text?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  icon: React.ReactNode;
}) {
  return (
    <Modal onClose={onCancel} className="account-dialog">
      <span className="account-dialog-icon">{icon}</span>
      <div className="confirm-title">{title}</div>
      {text ? <p className="confirm-text">{text}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn-primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          取消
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
  folderName,
  avatarDataUrl,
  loggedIn,
  message,
  onMessageDone,
  onOpenLogin,
  onSync,
  syncStatus,
  onOpenRename,
  onOpenAvatar,
  onOpenSwitch,
  onLogout,
  onLogoutAccount,
}: {
  accountName: string;
  folderName: string;
  avatarDataUrl: string | null;
  loggedIn: boolean;
  message: BbMessage | null;
  onMessageDone: () => void;
  onOpenLogin: () => void;
  onSync: () => void;
  syncStatus: string;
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
        {syncStatus ? <span className="bb-sync-status" role="status">{syncStatus}</span> : message ? (
          <span key={message.key} className="bb-msg-text" onAnimationEnd={onMessageDone}>
            {message.text}
          </span>
        ) : null}
      </div>
      {message && <div className="bb-emoji-slot"><span className="bb-emoji">{message.emoji}</span></div>}
      {menuOpen ? (
        <>
          <div
            className="avatar-menu-backdrop"
            aria-hidden="true"
            onMouseDown={() => setMenuOpen(false)}
          />
          <div className="avatar-menu" role="menu">
            <div className="am-head">{accountName}{folderName && folderName !== accountName ? `（文件夹 ${folderName}）` : ""}</div>
            <button
              type="button"
              className="am-item"
              role="menuitem"
              onClick={pick(loggedIn ? onLogout : onOpenLogin)}
            >
              <FeatherIcon kind="login" />
              <span>{loggedIn ? "退出登录" : "登录坚果云"}</span>
            </button>
            {loggedIn && <button type="button" className="am-item" role="menuitem" onClick={pick(onSync)}>
              <FeatherIcon kind="folder" />
              <span>立即同步</span>
            </button>}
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

/* ---------- 全局搜索条 ---------- */
function SearchBar({
  query,
  cards,
  onSelect,
  onQuery,
  onClose,
  inputRef,
}: {
  query: string;
  cards: LocalCard[];
  onSelect: (id: string) => void;
  onQuery: (q: string) => void;
  onClose: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ");
  const terms = normalize(query.trim()).split(" ").filter(Boolean);
  const matches = terms.length ? cards.flatMap((card) => {
    if (card.deletedAt) return [];
    const title = cardTitle(card);
    const body = card.kind === "notes" ? noteText(card.body) : card.lines.map((line) => line.text).join(" ");
    const tags = card.tags.join(" · ");
    const haystack = normalize([title, body, tags].join(" "));
    if (!terms.every((term) => haystack.includes(term))) return [];
    const index = normalize(body).indexOf(terms[0]);
    const from = Math.max(0, index - 16);
    const tagHit = card.tags.find((tag) => terms.some((term) => normalize(tag).includes(term)));
    const preview = index < 0 && tagHit ? `标签命中：${tagHit}` :
      `${from ? "…" : ""}${body.replace(/\s+/g, " ").slice(from, from + 100)}`;
    return [{ card, title, preview }];
  }) : [];
  return (
    <div className="search-wrap">
      <div className="searchbar">
        <FigIcon name="window-search" className="searchbar-icon" />
        <input
          ref={inputRef}
          className="search-input"
          type="text"
          value={query}
          placeholder="搜索便签和笔记 · 含标签"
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
      {terms.length > 0 ? (
        <div className="search-results">
          {!matches.length && <div className="search-no-result">没有找到相关内容</div>}
          {(["memos", "notes"] as const).map((kind) => {
            const group = matches.filter(({ card }) => card.kind === kind);
            if (!group.length) return null;
            return <section className="search-group" key={kind}>
              <div className="search-group-title">{kind === "memos" ? `便签 · ${group.length} 条` : `笔记 · ${group.length} 篇`}</div>
              {group.map(({ card, title, preview }) => <button type="button" className="search-hit" key={card.id} onClick={() => onSelect(card.id)}>
                <strong>{title}</strong>{preview && <span>{preview}</span>}
              </button>)}
            </section>;
          })}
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
          <svg width="4" height="9" viewBox="0 0 4 9" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3.3 .8L.8 4.5l2.5 3.7" />
          </svg>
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
  variant?: "welcome" | "local" | "login" | "new";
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
  selected = false,
  onClick,
}: {
  title: string;
  sub: string;
  icon?: "cloudUp" | "folder" | "folderPlus" | "folderOpen";
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`boot-option${selected ? " boot-option--selected" : ""}`} onClick={onClick}>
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
  onBackToRecovery,
  onReopenSwitch,
  onFolderReady,
  onRegisterFolder,
  showToast,
}: {
  boot: BootState;
  accountName: string;
  activeFolder: string | null;
  onNavigate: (b: BootState) => void;
  onBackToRecovery: () => void;
  onReopenSwitch: () => void;
  onFolderReady: (rec: FolderRecord, openNewMemo?: boolean, create?: boolean) => void;
  onRegisterFolder: (rec: FolderRecord) => void;
  showToast: (text: string, ms?: number) => void;
}) {
  const [folderPath, setFolderPath] = useState(() => isTauri() ? "" : "D:\\闪念数据");
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    void documentDir().then((path) => {
      if (live) setFolderPath((current) => current || `${normalizePath(path)}\\闪念数据`);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const [openPath, setOpenPath] = useState("");
  const directoryInput = useRef<HTMLInputElement>(null);
  const pickingDirectory = useRef(false);
  /* P1-3 模拟：没有真实文件系统时，用这里指定待打开文件夹里的内容，走 D41 三条分支 */
  const [simKind, setSimKind] = useState<FolderKind>("shimmer");
  const [openConfirm, setOpenConfirm] = useState<null | "empty" | "foreign">(null);

  const cleanPath = folderPath.trim().replace(/[\\/]+$/, "");
  const actualFolder = cleanPath ? `${cleanPath}\\${accountName}` : "";
  const openTarget = normalizePath(openPath);

  const openSelectedFolder = (path: string) => {
    const normalPath = normalizePath(path);
    onFolderReady({
      path: normalPath,
      kind: "shimmer",
      accountName: folderNameOf(normalPath) || accountName,
      avatar: null,
      nutstoreAccount: null,
    }, boot.page === "local");
    if (!isTauri()) showToast("已打开所选文件夹里的数据");
  };

  const chooseDirectory = async (purpose: "open" | "new") => {
    if (!isTauri()) {
      if (purpose === "open") directoryInput.current?.click();
      else showToast("演示：这里会打开系统的文件夹选择框");
      return;
    }
    if (pickingDirectory.current) return;
    pickingDirectory.current = true;
    try {
      const path = await open({ directory: true, title: purpose === "open" ? "打开已有的数据文件夹" : "选择存储位置" });
      if (path && purpose === "open") openSelectedFolder(path);
      else if (path) setFolderPath(path);
    } catch {
      showToast("无法打开文件夹选择器，请重试");
    } finally {
      pickingDirectory.current = false;
    }
  };

  /* P1-3：打开已有文件夹的三条分支（D41） */
  const handleOpenExisting = () => {
    if (!openTarget) {
      showToast("先选一个存放位置（已经填了默认路径）");
      return;
    }
    if (simKind === "shimmer") {
      openSelectedFolder(openTarget);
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
            <BrandLogo size={242} watermark />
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
      <div className="boot-page boot-local">
        <BootTopBar title="数据位置" onBack={() => onNavigate({ page: "welcome" })} />
        <BootHero title="数据存本地" sub="数据保存在这台设备的文件夹里，不联网也能使用。" align="left" variant="local">
          <FeatherIcon kind="folder" className="boot-folder-watermark" />
          <div className="boot-hero-tile"><FeatherIcon kind="folder" /></div>
        </BootHero>
        <div className="boot-group-title">选择数据文件夹</div>
        <BootOption
          icon="folderPlus"
          title="新建数据文件夹"
          sub="首次使用，选一个文件夹保存数据"
          selected
          onClick={() => onNavigate({ page: "newFolder", from: "local" })}
        />
        <BootOption
          icon="folderOpen"
          title="打开已有的数据文件夹"
          sub="选中存有闪念数据的文件夹"
          onClick={() => void chooseDirectory("open")}
        />
        <input
          ref={directoryInput}
          type="file"
          hidden
          {...{ webkitdirectory: "" }}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) openSelectedFolder(file.webkitRelativePath.split("/")[0]);
            event.currentTarget.value = "";
          }}
        />
        <BootInfo title="文件夹与账号" text="打开哪个文件夹，就使用它绑定的头像、用户名和坚果云账号。" />
      </div>
    );
  }

  if (boot.page === "newFolder") {
    return (
      <div className="boot-page boot-new">
        <BootTopBar
          title="新建数据文件夹"
          onBack={() => {
            if (boot.from === "switch") onReopenSwitch();
            else if (boot.from === "recovery") onBackToRecovery();
            else onNavigate({ page: "local" });
          }}
        />
        <BootHero title="新建数据文件夹" sub="便签、笔记和录音保存在本机，离线也能用。" align="left" variant="new">
          <FeatherIcon kind="folder" className="boot-folder-watermark boot-folder-watermark--thin" />
          <div className="boot-hero-tile">
            <FeatherIcon kind="folder" />
          </div>
        </BootHero>
        <label className="boot-field-title" htmlFor="new-folder-path">
          选择存储位置
        </label>
        <div className="boot-path-row">
          <input
            id="new-folder-path"
            className="boot-input"
            type="text"
            value={folderPath}
            onChange={(e) => setFolderPath(e.target.value)}
          />
          <button type="button" className="boot-path-picker" aria-label="选择文件夹" title="选择文件夹" onClick={() => void chooseDirectory("new")}>
            <FeatherIcon kind="folder" />
          </button>
        </div>
        <div className="boot-preview">
          <div className="boot-preview-title">实际文件夹</div>
          <div className="boot-preview-value">{actualFolder || "（先选存放位置）"}</div>
          <div className="boot-preview-note">将在所选位置下按账户名创建文件夹。</div>
        </div>
        <div className="boot-list">
          <div className="boot-list-title">文件夹中保存的内容</div>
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
            }, boot.from !== "recovery", true);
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
          placeholder="闪念数据文件夹"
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

  return (
    <div className="boot-page boot-login">
      <BootTopBar title="从坚果云同步" onBack={() => onNavigate({ page: "welcome" })} />
      <BootHero title="先选择本地数据目录" sub="闪念会把同步内容保存到这个目录。" align="left" variant="login">
        <NutstoreLogo />
      </BootHero>
      <BootOption icon="folder" title="选择本地目录" sub="进入闪念后，从底栏头像菜单连接坚果云"
        onClick={() => onNavigate({ page: "local" })} />
    </div>
  );
}

/* ---------- 设置 ---------- */
export type AsrProvider = "openai" | "tencent-flash" | "doubao-standard";

export interface OnlineEngine {
  apiUrl: string;
  modelId: string;
  provider?: AsrProvider;
  appId?: string;
  secretId?: string;
  scope?: string;
  credential?: string;
}

/* AI 引擎可保存多套在线大模型配置，切换时各自的密钥互不覆盖。 */
export interface AiProfile {
  id: string;
  name: string;
  apiUrl: string;
  modelId: string;
  credential: string;
}
export interface AiProfilesState { profiles: AiProfile[]; activeId: string }
export const AI_SLOTS: AiProfile[] = [
  { id: "doubao", name: "", apiUrl: "", modelId: "", credential: "summary" },
  { id: "hunyuan", name: "", apiUrl: "", modelId: "", credential: "summary-hunyuan" },
  { id: "custom", name: "", apiUrl: "", modelId: "", credential: "summary-custom" },
];
export const DOUBAO_ASR_DEFAULTS: OnlineEngine = {
  provider: "doubao-standard",
  apiUrl: "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit",
  modelId: "volc.seedasr.auc",
};

const TENCENT_ASR_DEFAULTS: OnlineEngine = {
  provider: "tencent-flash",
  apiUrl: "https://asr.cloud.tencent.com/asr/flash/v1",
  modelId: "16k_zh",
};

/* ---------- 各页内容区（P0：全部为空态，不编造内容） ---------- */
function CountBar({ label, onExport, onClearTrash }: { label: string; onExport?: () => void; onClearTrash?: () => void }) {
  const labelForAction = onClearTrash ? "清空回收站" : "导出";
  const action = onClearTrash ?? onExport;
  return (
    <div className="count-bar">
      <span>{label}</span>
      {action ? (
        <button type="button" className="count-export" title={labelForAction} aria-label={labelForAction} onClick={action}>
          <FigIcon name={onClearTrash ? "secondary-recycle" : "export"} />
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
  hotKind,
  onHotKind,
  hotChart,
  onHotChart,
  hotOpen,
  onHotToggle,
  onHotRetry,
  showToast,
}: {
  sub: string;
  domain: string | null;
  onDomain: (id: string | null) => void;
  region: HotRegion;
  onRegion: (v: HotRegion) => void;
  hotKind: HotKind;
  onHotKind: (v: HotKind) => void;
  hotChart: HotChart;
  onHotChart: (v: HotChart) => void;
  hotOpen: number[];
  onHotToggle: (idx: number) => void;
  onHotRetry: () => void;
  showToast: (text: string, ms?: number) => void;
}) {
  const [openNews, setOpenNews] = useState<string[]>([]);
  const toggleNews = (id: string) => setOpenNews((open) => open.includes(id) ? open.filter((value) => value !== id) : [...open, id]);
  if (sub === "hot") {
    /* Demo：三个下拉的组合决定下面唯一的列表，显示前 10 名（购物需求筛后有几条
       显示几条、上限 10 条，不硬凑）；榜单只对应用需求有效，选购物需求时变灰，
       旁边小字「购物需求无榜单切换」。下拉上方没有标签行，框里选中值居中。
       热点榜不加计数横条。拉取失败不占页面（红点在热点榜胶囊右上角，见 TabContent），
       列表完全没内容又没缓存时才在这里显示错误 + 重试。 */
    const items = hotItems(region, hotKind, hotChart).slice(0, 10);
    const isShop = hotKind === "shop";
    return (
      <div className="news-page news-page--hot">
        <div className="hot-filters">
          <label className="hotf">
            <select value={region} onChange={(e) => onRegion(e.target.value as HotRegion)} aria-label="热点榜地区">
              <option value="asia">亚洲</option>
              <option value="europe">欧美</option>
            </select>
          </label>
          <label className="hotf">
            <select value={hotKind} onChange={(e) => onHotKind(e.target.value as HotKind)} aria-label="热点榜需求">
              <option value="app">应用需求</option>
              <option value="shop">购物需求</option>
            </select>
          </label>
          <label className={`hotf${isShop ? " off" : ""}`}>
            <select
              value={hotChart}
              disabled={isShop}
              onChange={(e) => onHotChart(e.target.value as HotChart)}
              aria-label="热点榜榜单"
            >
              <option value="grossing">畅销榜</option>
              <option value="free">免费榜</option>
            </select>
            <small hidden={!isShop}>购物需求无榜单切换</small>
          </label>
        </div>
        {items.length === 0 ? (
          <div className="empty listerr">
            <div>没拉到榜单，也没有缓存可显示。</div>
            <button type="button" className="le-retry" onClick={onHotRetry}>
              重试
            </button>
          </div>
        ) : (
          <div>
            {items.map((item, i) => {
              const rank = i + 1;
              const open = hotOpen.includes(i);
              return (
                <div key={`${region}-${hotKind}-${hotChart}-${i}`} className={`hotitem${open ? " open" : ""}${i < 3 ? " top3" : ""}`}>
                  <button
                    type="button"
                    className="hothead"
                    aria-expanded={open}
                    onClick={() => onHotToggle(i)}
                  >
                    <span className="hotrank">{rank}</span>
                    <span className="hotmain">
                      <span className="hotname">{item.n}</span>
                      <span className="hotwhy">{item.w}</span>
                    </span>
                    <span className="hotchev" aria-hidden="true">›</span>
                  </button>
                  {open ? (
                    <div className="hotexpand">
                      <div className="hx-dm">
                        {isShop ? "购物需求" : "应用需求"} · 第 {rank} 名 · {hotCardRegionLabel(region, hotKind, hotChart)} · {hotDataMark(item, region, hotKind, hotChart)}
                      </div>
                      <div className="hx-lab">为什么热</div>
                      <p>{item.w}。</p>
                      <div className="hx-lab">证据类型</div>
                      <p>{hotEvText(hotKind, hotChart)}。{hotEvDesc(hotKind, hotChart)}</p>
                      <div className="hx-lab">数据来源（正式版）</div>
                      <p>{hotSrcText(region, hotKind, hotChart)}</p>
                      <div className="hx-lab">原文依据</div>
                      <p>
                        <a
                          className="dplink"
                          href={isShop ? "https://trends.google.com/trending" : "https://apps.apple.com/us/charts/iphone"}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {isShop ? "Google Trends 飙升榜来源页 ↗" : "App Store 榜单来源页 ↗"}
                        </a>
                      </p>
                      <div className="hx-note">{isShop ? "正式版链接到搜索页。" : "正式版链接到应用页面。"}</div>
                      <div className="pillrow">
                        <button
                          type="button"
                          className="pill"
                          onClick={() => showToast("存为便签在后续阶段接入")}
                        >
                          存为便签
                        </button>
                        <button
                          type="button"
                          className="pill"
                          onClick={() => showToast("存为笔记在后续阶段接入")}
                        >
                          存为笔记
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
  if (sub === "model") {
    const items = MODEL_NEWS.filter((item) => !item.deadline || new Date(`${item.deadline}T23:59:59`).getTime() >= Date.now());
    return <section className="news-page news-feed">
      <CountBar label={`模型资讯 · ${items.length} 条`} />
      {items.map((item) => {
        const key = `model-${item.id}`;
        const open = openNews.includes(key);
        return <article className={`news-story${open ? " open" : ""}`} key={key}>
          <button type="button" className="news-story-head" aria-expanded={open} onClick={() => toggleNews(key)}>
            <span><small>限时免费 · {item.deadline ? `截止 ${item.deadline.replaceAll("-", "/")}` : "期限待确认"}</small>
              <strong>{item.model} · {item.free}</strong></span>
            <Chevron dir={open ? "down" : "right"} />
          </button>
          {open && <div className="news-story-detail">
            <small>来源：{item.src}</small>
            <h4>限免内容</h4><p>{item.desc}</p>
            <h4>截止时间</h4><p>{item.deadlineText}</p>
            <details><summary>来源依据</summary><p>{item.srcNote}</p></details>
          </div>}
        </article>;
      })}
    </section>;
  }
  const dir = INTEREST_NEWS.find((item) => item.key === domain);
  return <section className="news-page news-feed">
    <div className="count-bar">
      <span>{dir ? `${dir.listName} · ${dir.items.length} 条` : `兴趣 · ${INTEREST_NEWS.length} 条`}</span>
      {dir ? <button type="button" className="count-export" aria-label="返回兴趣总览" onClick={() => onDomain(null)}>
        <Chevron dir="left" />
      </button> : <button type="button" className="count-export" aria-label="刷新兴趣资讯" onClick={() => showToast("已显示 Demo 资讯快照")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
        </svg>
      </button>}
    </div>
    {dir ? dir.items.map((item, index) => {
      const key = `${dir.key}-${index}`;
      const open = openNews.includes(key);
      return <article className={`news-story${open ? " open" : ""}`} key={key}>
        <button type="button" className="news-story-head" aria-expanded={open} onClick={() => toggleNews(key)}>
          <span><small>{item.src} · {item.time || "发布时间未知"}{index === 0 ? " · 重点" : ""}</small><strong>{item.title}</strong></span>
          <Chevron dir={open ? "down" : "right"} />
        </button>
        {open && <div className="news-story-detail"><p>{item.sum}</p>
          <a href={item.url} target="_blank" rel="noreferrer">查看原文</a>
        </div>}
      </article>;
    }) : INTEREST_NEWS.map((item) => (
      <article className="news-story" key={item.key}>
        <button type="button" className="news-story-head" onClick={() => onDomain(item.key)}>
          <span><small><b>{item.tag}</b> · {item.items[0].src} · {item.items[0].time}</small><strong>{item.items[0].title}</strong></span>
          <Chevron dir="right" />
        </button>
      </article>
    ))}
  </section>;
}

function TabContent({
  tab,
  sub,
  onSub,
  onExport,
  showToast,
  mic,
  onMic,
  localCards,
  recording, recordingList, microphones,
}: {
  tab: TabId;
  sub: string;
  onSub: (id: string) => void;
  onExport: () => void;
  showToast: (text: string, ms?: number) => void;
  mic: string;
  onMic: (v: string) => void;
  localCards: React.ReactNode;
  recording: ReturnType<typeof useRecording>;
  recordingList: React.ReactNode;
  microphones: DeviceOpt[];
}) {
  const [newsDomain, setNewsDomain] = useState<string | null>(null);
  const [hotRegion, setHotRegion] = useState<HotRegion>("asia");
  const [hotKind, setHotKind] = useState<HotKind>("app");
  const [hotChart, setHotChart] = useState<HotChart>("grossing");
  const [hotOpen, setHotOpen] = useState<number[]>([]);
  /* 热点榜拉取失败态（Demo：平时没有红点，失败才在热点榜胶囊右上角出现，
     悬停看气泡、点红点在浮层里点「重新获取」重试，列表仍显示上次结果）。
     外壳没有真实 RSS 拉取，静态演示数据即缓存，默认成功；真实拉取接入后
     由拉取结果驱动 hotFail。调试失败态可临时把初始值改成 true 验证。 */
  const [hotFail, setHotFail] = useState(false);
  const [hotFetching, setHotFetching] = useState(false);
  const [hotPopOpen, setHotPopOpen] = useState(false);
  const [hotTipOpen, setHotTipOpen] = useState(false);
  const hotTipTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setNewsDomain(null);
  }, [sub]);

  const runHotFetch = () => {
    if (hotFetching) return;
    setHotFetching(true);
    setHotPopOpen(false);
    window.setTimeout(() => {
      setHotFetching(false);
      /* 外壳无真实拉取：模拟拉取默认成功，红点消失、列表仍是缓存的演示数据。
         失败分支在真实拉取接入后接在这里：setHotFail(true) + Toast「拉取失败，已显示上次结果」。 */
      setHotFail(false);
    }, 800);
  };
  const onHotRegion = (v: HotRegion) => {
    setHotRegion(v);
    setHotOpen([]);
  };
  const onHotKind = (v: HotKind) => {
    setHotKind(v);
    setHotOpen([]);
  };
  const onHotChart = (v: HotChart) => {
    setHotChart(v);
    setHotOpen([]);
  };
  const onHotToggle = (idx: number) => {
    setHotOpen((cur) => (cur.includes(idx) ? cur.filter((x) => x !== idx) : [...cur, idx]));
  };

  const subnav = SUBNAV[tab];
  const countLabel = COUNT_LABEL[tab][sub] ?? "";
  const emptyText = EMPTY_TEXT[tab][sub] ?? "";

  const recordingPanel = (compact: boolean) => recording.active && (
    <RecordingPreview recording={recording} mic={mic} devices={microphones} onMic={onMic}
      icon={<FigIcon name="secondary-recording-mic" />} compact={compact}
      onEnd={recording.end}
    />
  );

  return (
    <div className="tab-content" data-tab={tab}>
      <div className={tab === "notes" || tab === "news" ? "subnav subnav--3" : "subnav"}>
        {subnav.map((s) => {
          const btn = (
            <button
              key={s.id}
              type="button"
              className={`sub-capsule${sub === s.id ? " selected" : ""}${s.muted ? " muted" : ""}${s.id === "mic" && recording.active ? " rec-active" : ""}`}
              title={s.title}
              aria-label={s.title}
              aria-pressed={s.id === "mic" ? recording.active : sub === s.id}
              onClick={() => {
                if (tab === "recording" && s.id === "mic") {
                  onSub("");
                  void recording.toggle();
                }
                else onSub(s.id);
              }}
            >
              <FigIcon name={s.icon} />
              {s.id === "mic" && recording.active && !recording.paused && <i className="rec-nav-dot" aria-hidden="true" />}
            </button>
          );
          /* Demo：热点榜拉取失败时，胶囊右上角出现红点（平时没有）；
             悬停约 150ms 浮出气泡（哪里异常 + 怎么刷新），点红点弹出小浮层，
             一句话原因 + 「重新获取」按钮。 */
          if (tab === "news" && s.id === "hot") {
            return (
              <span key={s.id} className="capwrap">
                {btn}
                {hotFail ? (
                  <button
                    type="button"
                    className="sdot err"
                    aria-label="拉取失败：网络请求超时。点击红点重新获取。"
                    onMouseEnter={() => {
                      window.clearTimeout(hotTipTimer.current);
                      hotTipTimer.current = window.setTimeout(() => {
                        if (!hotPopOpen) setHotTipOpen(true);
                      }, 150);
                    }}
                    onMouseLeave={() => {
                      window.clearTimeout(hotTipTimer.current);
                      setHotTipOpen(false);
                    }}
                    onClick={() => {
                      window.clearTimeout(hotTipTimer.current);
                      setHotTipOpen(false);
                      setHotPopOpen((v) => !v);
                    }}
                  />
                ) : null}
                {hotFail && hotTipOpen ? (
                  <span className="dottip">拉取失败：网络请求超时。点击红点重新获取。</span>
                ) : null}
                {hotFail && hotPopOpen ? (
                  <span className="pop">
                    <span className="pop-msg">拉取失败：网络超时，已显示上次结果。</span>
                    <span className="pop-acts">
                      <button type="button" className="primary" onClick={runHotFetch}>
                        重新获取
                      </button>
                    </span>
                  </span>
                ) : null}
              </span>
            );
          }
          return btn;
        })}
      </div>

      {tab === "recording" && recordingPanel(false)}
      {tab === "news" ? (
        <NewsContent
          sub={sub}
          domain={newsDomain}
          onDomain={setNewsDomain}
          region={hotRegion}
          onRegion={onHotRegion}
          hotKind={hotKind}
          onHotKind={onHotKind}
          hotChart={hotChart}
          onHotChart={onHotChart}
          hotOpen={hotOpen}
          onHotToggle={onHotToggle}
          onHotRetry={runHotFetch}
          showToast={showToast}
        />
      ) : tab === "recording" ? recordingList : localCards ?? (
        <>
          {countLabel ? (
            <CountBar
              label={countLabel}
              onExport={tab === "memos" || tab === "notes" ? onExport : undefined}
              onClearTrash={sub === "recycle" ? () => showToast("回收站是空的") : undefined}
            />
          ) : null}
          {emptyText ? <EmptyCard text={emptyText} /> : null}
        </>
      )}
    </div>
  );
}

/* ---------- 主应用 ---------- */
export default function App() {
  const [theme, setTheme] = useStored("shimmer.theme", "starlit_purple_blue");
  const [fontSize, setFontSize] = useStored("shimmer.fontSize", "standard");
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.theme = theme;
    dataset.fontSize = fontSize;
  }, [theme, fontSize]);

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
  /* 本机保留最近目录索引，数据以目录里的账号文件为准。 */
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
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(() => isTauri() && boot === null && !!activeFolder);
  const [folderBusy, setFolderBusy] = useState(false);
  const folderOperation = useRef(false);
  const startedFolder = useRef(false);
  const restoredSelection = useRef<string | null>(null);
  const cardsKey = cardStorageKey(activeFolder);
  const { cards, failed: cardsFailed } = useLocalCards(cardsKey);
  useEffect(() => {
    setSelectedCard(restoredSelection.current);
    restoredSelection.current = null;
  }, [cardsKey]);
  const [pinned, setPinned] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [maximizing, setMaximizing] = useState(false);
  const maximizeBusy = useRef(false);
  const resizeRevision = useRef(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  /* 托盘：启动时建一个托盘图标，点一下显示窗口；托盘菜单「显示 / 退出」。
     托盘是 Tauri core 功能（Cargo 里开 tray-icon feature），不用另装插件包。
     建不起来不影响主界面，失败就静默跳过。 */
  const closeApp = useRef<() => Promise<void>>(async () => {});
  const allowClose = useRef(false);
  const trayRef = useRef<TrayIcon | null>(null);
  const quitting = useRef(false);
  const showWorkspace = useCallback(async () => {
    const win = getCurrentWindow();
    await setWorkspaceVisible(true).catch(() => {});
    await win.unminimize().catch(() => {});
    await revealDockedWindow();
    await win.setFocus().catch(() => {});
  }, []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const menu = await Menu.new({
          items: [
            { id: "show", text: "显示", action: () => { void showWorkspace(); } },
            { id: "quit", text: "退出", action: () => { void closeApp.current(); } },
          ],
        });
        /* 托盘图标：明确用打包进安装包的 32x32 图标文件。之前用 defaultWindowIcon()
           一直是空白，因为它要 core:app:allow-default-window-icon 权限，capabilities
           里没有，调用被拦、拿不到图。resolveResource 要 core:path:allow-resolve-resource，
           Image.fromPath 要 core:image:allow-from-path，见 capabilities/default.json；
           图标文件要进 bundle.resources，见 tauri.conf.json。 */
        let icon: TauriImage | null = null;
        try {
          icon = await TauriImage.fromPath(await resolveResource("icons/32x32.png"));
        } catch {
          try {
            icon = await TauriImage.fromPath(await resolveResource("icons/icon.png"));
          } catch {
            icon = null;
          }
        }
        if (cancelled) return;
        const tray = await TrayIcon.new({
          ...(icon ? { icon } : {}),
          menu,
          tooltip: "闪念",
          action: (event) => {
            if (event.type === "Click" && event.button === "Left") void showWorkspace();
          },
        });
        trayRef.current = tray;
      } catch {
        // 托盘建不起来不影响主界面
      }
    })();
    return () => {
      cancelled = true;
      void trayRef.current?.close().catch(() => {});
      trayRef.current = null;
    };
  }, []);

  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((text: string, ms = 2200) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const [bbMessage, setBbMessage] = useState<BbMessage | null>(null);

  const [accountName, setAccountName] = useStored("shimmer.accountName", "本地账户");
  const [avatarDataUrl, setAvatarDataUrl] = useStored<string | null>("shimmer.avatar", null);
  const [reviewFreq, setReviewFreq] = useStored("shimmer.reviewFreq", "weekly");
  const [shortcuts, setShortcuts] = useStored<Record<string, string>>(
    "shimmer.shortcuts",
    SHORTCUT_DEFAULTS,
  );
  const voiceScope = loadingFolder ? undefined : getFolderData(cardsKey)?.accountId;
  type VoiceSettings = { provider?: "tencent-flash" | "doubao-standard"; tencent?: OnlineEngine; recFolder?: string; liveConsent?: boolean };
  const [voiceSettings, setVoiceSettings] = useStored<Record<string, VoiceSettings>>("shimmer.voiceProfiles", {});
  const voice = voiceScope ? voiceSettings[voiceScope] : undefined;
  const saveVoice = (changes: VoiceSettings) => {
    if (!voiceScope) return;
    const profiles = readStored<Record<string, VoiceSettings>>("shimmer.voiceProfiles", {});
    setVoiceSettings({ ...profiles, [voiceScope]: { ...profiles[voiceScope], ...changes } });
  };
  const asrProvider = voice?.provider ?? "tencent-flash";
  const tencentAsr: OnlineEngine = { ...TENCENT_ASR_DEFAULTS, ...voice?.tencent, scope: voiceScope };
  const doubaoAsr = { ...DOUBAO_ASR_DEFAULTS, scope: voiceScope };
  const activeAsr = asrProvider === "doubao-standard" ? doubaoAsr : tencentAsr;
  const [aiProfiles, setAiProfiles] = useStored<Record<string, AiProfilesState>>("shimmer.accountAiProfiles", {});
  const aiState = (voiceScope && aiProfiles[voiceScope]) || { profiles: AI_SLOTS, activeId: "doubao" };
  const setAiState = (next: AiProfilesState) => {
    if (!voiceScope) return;
    const profiles = readStored<Record<string, AiProfilesState>>("shimmer.accountAiProfiles", {});
    setAiProfiles({ ...profiles, [voiceScope]: next });
  };
  const activeAi = aiState.profiles.find((profile) => profile.id === aiState.activeId) ?? aiState.profiles[0];
  const summary: OnlineEngine = {
    apiUrl: activeAi.apiUrl, modelId: activeAi.modelId, credential: activeAi.credential, scope: voiceScope,
  };
  const [mic, setMic] = useStored("shimmer.mic", "mic-array");
  const [speaker, setSpeaker] = useStored("shimmer.speaker", "spk-realtek");
  const recFolder = voice?.recFolder ?? DEFAULT_RECORDINGS;
  const microphones = useMicrophones();
  const setupResolve = useRef<((config?: OnlineEngine) => void) | null>(null);
  const [speechSetup, setSpeechSetup] = useState<"tencent-flash" | "doubao-standard" | undefined>();
  const [captionSetupOpen, setCaptionSetupOpen] = useState(false);
  useEffect(() => {
    if (!settingsOpen) {
      setSpeechSetup(undefined);
    }
  }, [settingsOpen]);
  const hasTencent = () => !!(voiceScope && tencentAsr.appId && tencentAsr.secretId) &&
    invoke<boolean>("has_model_key", { engine: "asr-tencent", scope: voiceScope });
  const chooseAutoTranscription = async () => {
    if (asrProvider === "doubao-standard") {
      try {
        const [hasKey, storage] = await Promise.all([
          invoke<boolean>("has_model_key", { engine: "asr-doubao", scope: voiceScope }),
          invoke<{ settings: unknown; enabled: boolean }>("read_recording_storage", { scope: voiceScope }),
        ]);
        if (hasKey && storage.settings && storage.enabled) return activeAsr;
      } catch { /* fall through to the explicit, non-switching notice below */ }
      showToast("录音已保存，豆包正式转写未启用或配置不完整，未自动切换服务商", 5200);
      return undefined;
    }
    if (await hasTencent()) return activeAsr;
    showToast("录音已保存，连接腾讯云后即可转写", 4500);
  };
  const finishCaptionSetup = (config?: OnlineEngine) => {
    setupResolve.current?.(config);
    setupResolve.current = null;
    setCaptionSetupOpen(false);
  };
  const getCaptionConfig = async () => {
    if (!voice?.liveConsent) {
      if (!await confirm("开启后，录音时会实时上传音频到腾讯云进行识别。", {
        title: "开启实时字幕？", okLabel: "开启", cancelLabel: "取消",
      })) return;
      saveVoice({ liveConsent: true });
    }
    if (await hasTencent()) return tencentAsr;
    return new Promise<OnlineEngine | undefined>((resolve) => {
      setupResolve.current = resolve;
      setCaptionSetupOpen(true);
    });
  };
  const saveSpeech = (config: OnlineEngine, activate: boolean) => {
    if (config.provider === "doubao-standard") {
      if (activate) saveVoice({ provider: "doubao-standard" });
      return;
    }
    const { scope, ...deviceConfig } = config;
    saveVoice({ tencent: deviceConfig, ...(activate ? { provider: "tencent-flash" } : {}) });
  };
  const recording = useRecording(boot === null && !loadingFolder ? activeFolder : null, recFolder, mic, showToast,
    chooseAutoTranscription, getCaptionConfig);
  useEffect(() => {
    if (!recording.active && captionSetupOpen) finishCaptionSetup();
  }, [recording.active, captionSetupOpen]);
  useCaptionOverlay(recording);
  const recordingPending = recording.phase !== "idle";
  const recordingActions = useRef(recording);
  recordingActions.current = recording;

  const [dialog, setDialog] = useState<
    null | "login" | "sync" | "rename" | "avatar" | "switch" | "logout" | "logoutAccount"
  >(null);
  const [switchPending, setSwitchPending] = useState<string | null>(null);
  const [switchPicked, setSwitchPicked] = useState<FolderRecord | null>(null);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginSecret, setLoginSecret] = useState("");
  const [renameName, setRenameName] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [syncSpace, setSyncSpace] = useState("default");
  const [syncPreview, setSyncPreview] = useState<SyncFile | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const syncLock = useRef(false);
  const [syncError, setSyncError] = useState("");
  const [syncDrafts, setSyncDrafts] = useState<UnsavedEdit[]>([]);
  const [phoneSyncEnabled, setPhoneSyncEnabled] = useStored("shimmer.phone-sync", true);
  const phoneSyncEnabledRef = useRef(phoneSyncEnabled);
  const phoneSyncPending = useRef(Promise.resolve());
  const [connectedScope, setConnectedScope] = useState<string | null>(null);
  const cloudSync = voiceScope ? getFolderData(cardsKey)?.cloudSync : undefined;
  const loggedIn = !!(voiceScope && connectedScope === voiceScope && cloudSync);
  useEffect(() => {
    if (!voiceScope || !cloudSync?.account) return;
    let live = true;
    void invoke<boolean>("has_nutstore_connection", { scope: voiceScope, account: cloudSync.account })
      .then((connected) => { if (live) setConnectedScope(connected ? voiceScope : null); })
      .catch(() => { if (live) setConnectedScope(null); });
    return () => { live = false; };
  }, [voiceScope, cloudSync?.account]);

  /* 进入主界面即显示欢迎语（滑入、停 15 秒、滑走；P0 每打开一次都显示，P9 接真实消息队列） */
  useEffect(() => {
    if (boot === null) {
      setBbMessage({ text: "欢迎使用闪念", emoji: "👋", key: Date.now() });
    } else {
      setBbMessage(null);
    }
  }, [boot]);

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let live = true;
    const refresh = () => {
      if (maximizeBusy.current) return;
      const revision = ++resizeRevision.current;
      void win.isMaximized().then((value) => {
        if (live && revision === resizeRevision.current && !maximizeBusy.current) setMaximized(value);
      }).catch(() => {});
    };
    refresh();
    const unlisten = win.onResized(refresh);
    return () => {
      live = false;
      void unlisten.then((remove) => remove()).catch(() => {});
    };
  }, []);

  const toggleWorkspaceSize = async () => {
    if (!isTauri() || maximizeBusy.current) return;
    maximizeBusy.current = true;
    resizeRevision.current++;
    // Hide the rail in the current paint before Windows grows the window.
    flushSync(() => setMaximizing(true));
    try {
      setMaximized(await invoke<boolean>("set_workspace_maximized", { maximized: !maximized }));
    } catch {
      await getCurrentWindow().isMaximized().then(setMaximized).catch(() => {});
    } finally {
      maximizeBusy.current = false;
      setMaximizing(false);
    }
  };

  const enterMain = useCallback(() => {
    setBooted(true);
    setBoot(null);
    setSettingsOpen(false);
  }, [setBooted]);

  /* 绑定账号目录时，磁盘资料优先于本机的最近目录索引。 */
  const bindFolder = useCallback(
    (rec: FolderRecord, data?: FolderData) => {
      const stored = folders[rec.path];
      const finalRec = data ? { ...rec, ...data.profile }
        : stored && stored.kind === "shimmer" ? stored : rec;
      if (data) {
        const key = cardStorageKey(finalRec.path);
        attachFolderData(key, finalRec.path, data);
        restoredSelection.current = key === cardsKey ? null : data.view.selected ?? null;
        setSelectedCard(data.view.selected ?? null);
        setTab(data.view.tab);
        setSubByTab(data.view.sub);
      }
      setFolders({ ...folders, [finalRec.path]: finalRec });
      setActiveFolder(finalRec.path);
      setAccountName(finalRec.accountName);
      setAvatarDataUrl(finalRec.avatar);
      setNutstoreAccount(finalRec.nutstoreAccount);
      setFolderMissing(false);
      setDataCorrupt(false);
    },
    [
      folders,
      cardsKey,
      setTab,
      setSubByTab,
      setFolders,
      setActiveFolder,
      setAccountName,
      setAvatarDataUrl,
      setNutstoreAccount,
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

  const goRecovery = useCallback((reason: "missing" | "corrupt") => {
    setRecoveryReason(reason);
    setBoot({ page: "recovery", reason });
  }, []);

  const runFolderOperation = async (action: () => Promise<void>) => {
    if (folderOperation.current) return;
    folderOperation.current = true;
    setFolderBusy(true);
    try { await action(); } catch (error) { showToast(dataErrorMessage(error), 4800); }
    finally {
      folderOperation.current = false;
      setFolderBusy(false);
    }
  };

  const loadAccount = async (rec: FolderRecord, newMemo: boolean, create: boolean) => {
    if (!isTauri()) {
      bindFolder(rec);
      if (newMemo) {
        setTab("memos");
        setSubByTab({ ...subByTab, memos: "new" });
      }
      return true;
    }
    const key = cardStorageKey(rec.path);
    if (key === cardsKey && getFolderData(key)) await flushFolderData(key);
    let data = create ? null : await openFolderData(rec.path);
    if (!data) {
      const legacy = Object.values(folders).find((folder) => folder.kind === "shimmer" && cardStorageKey(folder.path) === key);
      const oldCards = readLegacyCards(key);
      if (legacy || oldCards.length) {
        const accepted = await confirm("这个目录关联了旧版闪念数据。将便签、笔记和账号资料写入所选目录，旧版数据会保留。", {
          title: "将旧版数据写入目录", okLabel: "写入目录", cancelLabel: "取消",
        });
        if (!accepted) return false;
      } else if (!create) {
        const accepted = await confirm("所选目录没有闪念数据文件。要在这里初始化一个本地账号吗？", {
          title: "初始化本地账号", okLabel: "初始化", cancelLabel: "取消",
        });
        if (!accepted) return false;
      }
      const profile = legacy ?? rec;
      data = {
        version: 1,
        profile: { accountName: profile.accountName, avatar: profile.avatar, nutstoreAccount: profile.nutstoreAccount },
        cards: oldCards,
        view: legacy && key === cardsKey ? { tab, sub: subByTab } : {
          tab: "memos", sub: { memos: newMemo ? "new" : "", notes: "", recording: "", news: "interest" },
        },
      };
      await createFolderData(rec.path, data);
    }
    bindFolder(rec, data);
    return true;
  };

  const handleFolderReady = (rec: FolderRecord, openNewMemo = false, create = false) => {
    void runFolderOperation(async () => {
      if (await loadAccount(rec, openNewMemo, create)) {
        enterMain();
        if (isTauri()) showToast(`数据目录已打开 · ${rec.path}`);
      }
    });
  };

  useEffect(() => {
    if (!loadingFolder || !activeFolder || startedFolder.current) return;
    startedFolder.current = true;
    const rec = folders[activeFolder] ?? {
      path: activeFolder, kind: "shimmer" as const, accountName, avatar: avatarDataUrl, nutstoreAccount,
    };
    void (async () => {
      try {
        if (!await loadAccount(rec, false, false)) goRecovery("missing");
      } catch (error) {
        const message = dataErrorMessage(error);
        goRecovery(message.includes("找不到数据目录") ? "missing" : "corrupt");
        showToast(message, 4800);
      } finally {
        setLoadingFolder(false);
      }
    })();
  });

  useEffect(() => {
    if (!isTauri() || loadingFolder || boot !== null) return;
    const data = getFolderData(cardsKey);
    if (!data) return;
    const view = { tab, sub: subByTab, selected: selectedCard };
    const profile = { accountName, avatar: avatarDataUrl, nutstoreAccount };
    const changes: Partial<FolderData> = {};
    if (JSON.stringify(data.view) !== JSON.stringify(view)) changes.view = view;
    if (JSON.stringify(data.profile) !== JSON.stringify(profile)) changes.profile = profile;
    if (changes.view || changes.profile) updateFolderData(cardsKey, changes);
  }, [cardsKey, loadingFolder, boot, tab, subByTab, selectedCard, accountName, avatarDataUrl, nutstoreAccount]);

  useEffect(() => {
    const dataError = (event: Event) => showToast((event as CustomEvent<string>).detail, 4800);
    window.addEventListener("shimmer-data-error", dataError);
    return () => window.removeEventListener("shimmer-data-error", dataError);
  }, [showToast]);

  const backupAccount = () => void runFolderOperation(async () => {
    const data = getFolderData(cardsKey);
    if (!isTauri() || !data) throw new Error("请先在 Windows 上打开一个本地账号");
    const name = data.profile.accountName.replace(/[<>:"/\\|?*]/g, "_");
    const date = new Intl.DateTimeFormat("sv-SE").format(new Date());
    const path = await save({ title: "备份完整数据", defaultPath: `闪念-${name}-${date}-${Date.now()}.zip`,
      filters: [{ name: "闪念备份", extensions: ["zip"] }] });
    if (!path) return;
    await saveFolderBackup(path, getFolderData(cardsKey) ?? data);
    showToast("备份已保存到所选位置");
  });

  const restoreAccount = () => void runFolderOperation(async () => {
    if (recordingPending) { showToast("请先完成当前录音，再切换数据目录"); return; }
    if (!isTauri()) throw new Error("请使用 Windows 版恢复备份");
    const path = await open({ title: "选择闪念备份", filters: [{ name: "闪念备份", extensions: ["zip"] }] });
    if (!path) return;
    const data = await loadFolderBackup(path);
    const folder = await open({ directory: true, title: "选择一个空文件夹以恢复账号" });
    if (!folder) return;
    await createFolderData(folder, data, true);
    bindFolder({ path: folder, kind: "shimmer", ...data.profile }, data);
    enterMain();
    showToast(`已恢复「${data.profile.accountName}」· ${data.cards.length} 张卡片`);
  });

  /* 打开切换本地账号弹窗：本机已有账号按登记的文件夹列出；旧状态下当前文件夹未登记时先补登记 */
  const openSwitch = useCallback(() => {
    if (recordingPending) { showToast("请先完成当前录音，再切换账号"); return; }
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
    const alternative = Object.values(folders).find((folder) => folder.kind === "shimmer" && folder.path !== activeFolder);
    setSwitchPicked(null);
    setSwitchPending(alternative?.path ?? activeFolder);
    setDialog("switch");
  }, [activeFolder, folders, setFolders, accountName, avatarDataUrl, nutstoreAccount, recordingPending, showToast]);

  const applySwitch = () => {
    if (recordingPending) { showToast("请先完成当前录音，再切换账号"); return; }
    const target = switchPending;
    if (!target || target === activeFolder) return;
    const selected = folders[target] ?? (switchPicked?.path === target ? switchPicked : null);
    if (!selected) return;
    void runFolderOperation(async () => {
      if (await loadAccount(selected, false, false)) {
        setDialog(null);
        enterMain();
        showToast("已切换本地账号");
      }
    });
  };

  const chooseExistingAccount = () => void runFolderOperation(async () => {
    const path = await open({ directory: true, title: "打开闪念数据文件夹" });
    if (!path) return;
    if (!folders[path]) {
      const data = await openFolderData(path);
      setSwitchPicked({ path, kind: "shimmer", ...(data?.profile ?? {
        accountName: folderNameOf(path), avatar: null, nutstoreAccount: null,
      }) });
    }
    setSwitchPending(path);
  });

  const switchTab = useCallback(
    (id: TabId) => {
      setSelectedCard(null);
      setTab(id);
      setSettingsOpen(false);
    },
    [setTab],
  );

  const onSub = (id: string) => {
    setSelectedCard(null);
    const cur = subByTab[tab];
    const next = cur === id ? (tab === "news" ? "interest" : "") : id;
    setSubByTab({ ...subByTab, [tab]: next });
  };

  const changingPin = useRef(false);
  const togglePin = async () => {
    if (changingPin.current) return;
    changingPin.current = true;
    const next = !pinned;
    try {
      if (isTauri()) await invoke("set_workspace_topmost", { enabled: next });
      setPinned(next);
      if (isTauri()) {
        try { await raiseFloats(); }
        catch { showToast("主窗口置顶状态已更新，浮贴置顶失败，请重新打开浮贴"); return; }
      }
      showToast(next ? "窗口已置顶" : "已取消置顶");
    } catch (error) {
      showToast(typeof error === "string" ? error : "无法切换窗口置顶");
    } finally {
      changingPin.current = false;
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
      if (combo === sc("rec-toggle")) {
        e.preventDefault();
        setSettingsOpen(false);
        switchTab("recording");
        void recordingActions.current.toggle();
      } else if (combo === sc("rec-stop") && recordingActions.current.active) {
        e.preventDefault();
        recordingActions.current.end(false);
      } else if (combo === sc("tab-memos")) {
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
        if (isTauri()) getCurrentWindow().minimize().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boot, dialog, searchOpen, shortcuts, switchTab]);

  const scheduled = JSON.stringify(cards.filter((card) => !card.deletedAt && card.reminderAt !== undefined)
    .map((card) => ({ id: card.id, title: cardTitle(card), at: card.reminderAt }))
    .sort((left, right) => left.id.localeCompare(right.id)));
  const reminderQueue = useRef(Promise.resolve());
  useEffect(() => {
    if (!isTauri() || !/Windows/.test(navigator.userAgent) || loadingFolder || boot !== null || cardsFailed) return;
    reminderQueue.current = reminderQueue.current.catch(() => {}).then(async () => {
      await flushFolderData(cardsKey);
      await invoke("sync_windows_reminders", { scope: getFolderData(cardsKey)?.accountId ?? cardsKey, reminders: JSON.parse(scheduled) });
    }).catch(() => { showToast("Windows 提醒登记失败，便签已保存在本机", 4800); });
  }, [scheduled, cardsKey, loadingFolder, boot, cardsFailed, showToast]);

  closeApp.current = async () => {
    if (quitting.current) return;
    quitting.current = true;
    try {
      if (recordingPending) {
        await showWorkspace();
        showToast("请先完成或丢弃当前录音，再退出闪念");
        return;
      }
      if (hasUnsavedNotes() || unsavedFloats().length) {
        await showWorkspace();
        if (!await confirm("有笔记尚未按 Ctrl+S 保存。退出将放弃这些修改。", {
          title: "仍有未保存的笔记", okLabel: "放弃并退出", cancelLabel: "继续编辑",
        })) return;
      }
      await flushFolderData(cardsKey);
      // A queued notification must not hold the tray Exit action open indefinitely.
      let timeout = 0;
      try {
        await Promise.race([reminderQueue.current.catch(() => {}), new Promise<void>((resolve) => {
          timeout = window.setTimeout(resolve, 1500);
        })]);
      } finally { window.clearTimeout(timeout); }
      allowClose.current = true;
      await invoke("exit_shimmer");
    } catch {
      allowClose.current = false;
      await showWorkspace().catch(() => {});
      showToast("暂时无法完成退出，请重试");
    } finally { quitting.current = false; }
  };
  useEffect(() => {
    if (!isTauri()) return;
    const listener = getCurrentWindow().onCloseRequested((event) => {
      if (allowClose.current) return;
      event.preventDefault();
      void closeApp.current();
    });
    return () => { void listener.then((remove) => remove()).catch(() => {}); };
  }, []);

  const jumpToCard = (id: string) => {
    const card = cards.find((entry) => entry.id === id && !entry.deletedAt);
    if (!card || boot) return;
    setTab(card.kind);
    setSubByTab({ ...subByTab, [card.kind]: "" });
    setSettingsOpen(false);
    setSelectedCard(id);
    requestAnimationFrame(() => document.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
  };
  const saveFloat = (id: string, changes: Partial<Pick<LocalCard, "title" | "body" | "lines">>) => {
    try {
      changeCard(cardsKey, id, (current) => current && !current.deletedAt ? { ...current, ...changes, updatedAt: Date.now() } : current);
      return true;
    } catch {
      showToast("浮贴保存失败");
      return false;
    }
  };
  const { floats, toggleFloat, closeFloat, raiseFloats, unsavedFloats, focusFloat } = useCardWindows(cardsKey, cards, boot === null, jumpToCard, (id) => toggleCardPin(id), saveFloat, showToast);

  const saveCard = (card: LocalCard) => {
    try {
      changeCard(cardsKey, card.id, (saved) => ({ ...card, pinned: card.deletedAt ? false : saved?.pinned }));
      return true;
    } catch {
      showToast("保存失败，当前修改还留在编辑器里");
      return false;
    }
  };
  const saveRecordingNote = (title: string, text: string) => {
    const now = Date.now();
    const paragraphs = document.createElement("div");
    for (const line of text.split(/\r?\n/)) {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      paragraphs.append(paragraph);
    }
    const card: LocalCard = {
      id: crypto.randomUUID(), kind: "notes", title, body: paragraphs.innerHTML,
      tags: [], lines: [], createdAt: now, updatedAt: now,
    };
    if (saveCard(card)) showToast("已保存为笔记");
  };
  const toggleCardPin = (id: string) => {
    try { changeCard(cardsKey, id, (card) => card && { ...card, pinned: !card.pinned }); }
    catch { showToast("贴边状态保存失败"); }
  };

  const closeAccountDialog = () => {
    if (syncLock.current) return;
    setDialog(null);
    setLoginSecret("");
    setSyncError("");
    setSyncDrafts([]);
    setSyncPreview(null);
  };

  const openSyncDraft = async ({ id, source }: UnsavedEdit) => {
    if (source === "float") {
      try {
        await focusFloat(id);
        closeAccountDialog();
      } catch { showToast("无法打开这张浮贴，请检查浮贴是否仍开着"); }
      return;
    }
    if (source === "note" && !cards.some((card) => card.id === id && !card.deletedAt)) {
      showToast("这篇笔记已不在列表，请先检查回收站");
      return;
    }
    closeAccountDialog();
    if (source === "new") {
      switchTab("notes");
      setSubByTab({ ...subByTab, notes: "new" });
    } else jumpToCard(id);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(
      `[data-card-id="${CSS.escape(id)}"] .local-card-title`,
    )?.focus());
  };

  const runCloudAction = async (operation: () => Promise<void>, background = false) => {
    if (syncLock.current) return;
    syncLock.current = true;
    setSyncBusy(true);
    setSyncError("");
    try { await operation(); }
    catch (error) {
      if (background) console.warn("坚果云自动同步失败", dataErrorMessage(error));
      else setSyncError(dataErrorMessage(error));
    }
    finally { syncLock.current = false; setSyncBusy(false); }
  };

  const loginFromMenu = () => void runCloudAction(async () => {
    const account = loginEmail.trim().toLowerCase();
    const space = syncSpace.trim().toLowerCase();
    const data = getFolderData(cardsKey);
    if (!voiceScope || !data) throw new Error("请先打开本地闪念账户");
    if (!account || !loginSecret.trim()) throw new Error("请填写坚果云邮箱和应用密码");
    if (!/^[a-z0-9-]{1,48}$/.test(space)) throw new Error("同步空间仅支持小写英文字母、数字和连字符");
    const previous = data.cloudSync;
    if (previous?.remoteId && (previous.account !== account || previous.space !== space)) {
      throw new Error("该本地账户已绑定另一个同步空间，请使用原空间，或切换到另一个本地账户");
    }
    const remote = await invoke<SyncFile>("connect_nutstore", { scope: voiceScope, account, password: loginSecret, space });
    setLoginSecret("");
    readSnapshot(remote);
    const binding: CloudSync = previous?.account === account && previous.space === space ? previous : { account, space };
    const latest = getFolderData(cardsKey);
    if (!latest || latest.accountId !== voiceScope) throw new Error("本地账户已切换，请重新连接");
    updateFolderData(cardsKey, { cloudSync: binding, profile: { ...latest.profile, nutstoreAccount: account } });
    await flushFolderData(cardsKey);
    setNutstoreAccount(account);
    setConnectedScope(voiceScope);
    setSyncPreview(binding.remoteId ? null : remote);
    setDialog("sync");
  });

  const syncNow = (background = false) => runCloudAction(async () => {
    if (!background) setSyncDrafts([]);
    const data = getFolderData(cardsKey);
    const binding = data?.cloudSync;
    if (!data || !binding || !voiceScope || !loggedIn || !activeFolder) throw new Error("请先连接坚果云");
    const notes = unsavedNotes(cardsKey);
    const floating = unsavedFloats();
    if (notes.length || floating.length) {
      if (!background) setSyncDrafts([
        ...notes.map(({ card, isNew }): UnsavedEdit => ({ id: card.id, title: card.title, source: isNew ? "new" : "note" })),
        ...floating.map((draft): UnsavedEdit => ({ ...draft, source: "float" })),
      ]);
      return;
    }
    if (recordingPending || recording.transcribing.size) throw new Error("请先完成录音或转写，再同步");
    const address = { scope: voiceScope, account: binding.account, space: binding.space };
    await flushFolderData(cardsKey);
    const file = syncPreview ?? await invoke<SyncFile>("read_nutstore", address);
    const remote = readSnapshot(file);
    if (binding.remoteId && (remote?.id !== binding.remoteId ||
        Object.keys(binding.base ?? {}).some((id) => !Object.hasOwn(remote?.entries ?? {}, id)))) {
      throw new Error("云端同步文件已丢失或被替换，已暂停同步。本地数据仍可使用。");
    }
    const atStart = getFolderData(cardsKey);
    if (!atStart || atStart.accountId !== voiceScope) throw new Error("本地账户已切换，请重新同步");
    const local = localEntries(atStart.cards, binding.base, atStart.deletedCardIds, atStart.cardDeletions);
    const merged = await mergeEntries(local, remote?.entries ?? {}, binding.base);
    const id = remote?.id ?? crypto.randomUUID();
    const folder = activeFolder;
    const expected = await invoke<Entries<RecordingData>>("read_recording_sync_state", { folder });
    const remoteRecordings = remote?.recordings ?? {};
    const audioMerge = await mergeEntries(expected, remoteRecordings);
    const willWrite = remote?.version !== 2 || JSON.stringify(merged.entries) !== JSON.stringify(remote.entries) ||
      JSON.stringify(audioMerge.entries) !== JSON.stringify(remoteRecordings);
    if (willWrite && remote && !file.etag) {
      throw new Error("坚果云未返回可安全覆盖的文件版本。两边数据已保留，请勿删除云端同步文件。");
    }
    const liveAudio = Object.values(audioMerge.entries).filter((row) => !isDeletion(row)) as RecordingData[];
    const remoteKeys = new Set(Object.values(remoteRecordings).flatMap((row) => isDeletion(row) ? [] : [row.audio]));
    const localSource = new Map(Object.values(expected).flatMap((row) => isDeletion(row) ? [] : [[row.audio, row.id] as const]));
    for (const row of liveAudio) {
      if (remoteKeys.has(row.audio)) continue;
      const source = localSource.get(row.audio);
      if (!source) throw new Error("找不到同步所需的原录音");
      await invoke("upload_nutstore_audio", { ...address, folder, id: source, key: row.audio });
      remoteKeys.add(row.audio);
    }
    for (const row of liveAudio) {
      const current = expected[row.id];
      if (current && !isDeletion(current) && current.audio === row.audio) continue;
      await invoke("download_nutstore_audio", { ...address, folder, id: row.id, key: row.audio });
    }
    if (willWrite) {
      try {
        await invoke("write_nutstore", { ...address, etag: file.etag, create: !remote,
          body: JSON.stringify({ version: 2, id, entries: merged.entries, recordings: audioMerge.entries }) });
      } catch (error) {
        if (syncPreview) {
          const fresh = await invoke<SyncFile>("read_nutstore", address).catch(() => null);
          if (fresh) {
            readSnapshot(fresh);
            setSyncPreview(fresh);
          }
        }
        throw error;
      }
    }
    await invoke("apply_recording_sync", { folder, expected, entries: audioMerge.entries });
    await recording.reload();
    const activeKeys = new Set(liveAudio.map((row) => row.audio));
    const cleanedAudio = new Set((binding.cleanedAudio ?? []).filter((key) => !activeKeys.has(key)));
    const obsolete = new Set(Object.values(audioMerge.entries).flatMap((row) =>
      row && isDeletion(row) && row.audio && !activeKeys.has(row.audio) && !cleanedAudio.has(row.audio) ? [row.audio] : []));
    let cleanupFailed = false;
    for (const key of obsolete) {
      try {
        await invoke("remove_nutstore_audio", { ...address, key });
        cleanedAudio.add(key);
      } catch { cleanupFailed = true; }
    }
    const base = await fingerprints(merged.entries);
    const localBase = await fingerprints(local);
    for (;;) {
      const latest = getFolderData(cardsKey);
      if (!latest || latest.accountId !== voiceScope) throw new Error("本地账户已切换，请重新同步");
      const result = latest.cards === atStart.cards ? merged
        : await mergeEntries(localEntries(latest.cards, localBase, latest.deletedCardIds, latest.cardDeletions), merged.entries, localBase);
      if (getFolderData(cardsKey)?.cards !== latest.cards) continue;
      updateFolderData(cardsKey, { cards: syncCards(result.entries, latest.cards),
        cloudSync: { ...binding, remoteId: id, base, cleanedAudio: [...cleanedAudio], lastSync: Date.now() } });
      window.dispatchEvent(new CustomEvent("shimmer-cards-changed", { detail: cardsKey }));
      break;
    }
    await flushFolderData(cardsKey);
    if (!background) {
      setSyncPreview(null);
      setDialog(null);
    }
    const conflicts = merged.conflicts + audioMerge.conflicts;
    if (!background || cleanupFailed || conflicts) {
      showToast(cleanupFailed ? "同步完成，部分云端录音待下次清理"
        : conflicts ? `同步完成，保留了 ${conflicts} 份冲突副本` : "坚果云同步完成");
    }
    if (phoneSyncEnabledRef.current) {
      // Keep exports in sync order while letting primary sync finish independently.
      phoneSyncPending.current = phoneSyncPending.current.then(async () => {
        if (!phoneSyncEnabledRef.current) return;
        await invoke("write_nutstore_phone_sync", { ...address, body: JSON.stringify(phoneSyncFile(merged.entries)) });
      }).catch((error) => {
        console.warn("手机备忘录同步失败", dataErrorMessage(error));
      });
    }
  }, background);

  const tryAutoSync = useEffectEvent(() => {
    if (syncLock.current || dialog || recordingPending || recording.transcribing.size ||
        unsavedNotes(cardsKey).length || unsavedFloats().length) return false;
    void syncNow(true);
    return true;
  });
  useEffect(() => {
    if (!loggedIn || !cloudSync?.remoteId) return;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (!tryAutoSync()) schedule(); }, 1500);
    };
    const onSave = (event: Event) => {
      if ((event as CustomEvent<string>).detail === cardsKey) schedule();
    };
    window.addEventListener(cardsSaved, onSave);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(cardsSaved, onSave);
    };
  }, [cardsKey, loggedIn, cloudSync?.remoteId]);

  const openSync = () => void runCloudAction(async () => {
    setSyncDrafts([]);
    setDialog("sync");
    if (!voiceScope || !cloudSync || cloudSync.remoteId) return;
    const file = await invoke<SyncFile>("read_nutstore", { scope: voiceScope, account: cloudSync.account, space: cloudSync.space });
    readSnapshot(file);
    setSyncPreview(file);
  });

  const exitNutstoreLogin = () => {
    const scope = voiceScope;
    if (!scope) return;
    void invoke("disconnect_nutstore", { scope }).then(() => {
      setConnectedScope(null);
      closeAccountDialog();
      showToast("已断开坚果云，本地数据仍可使用");
    }).catch((error) => showToast(dataErrorMessage(error)));
  };

  /* P1-5：退出账号 = 本地与坚果云一起退出，解绑当前文件夹，回到欢迎页；登记的文件夹记录保留，下次可再选 */
  const exitAccount = () => {
    if (recordingPending) { setDialog(null); showToast("请先完成当前录音，再退出账号"); return; }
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
    reader.onerror = () => showToast("无法读取图片");
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setAvatarPreview(reader.result);
      setDialog("avatar");
    };
    reader.readAsDataURL(file);
  };

  const visibleTab = tab;
  const sub = subByTab[tab] ?? (tab === "news" ? "interest" : "");
  const preview = syncPreview ? readSnapshot(syncPreview) : null;
  const previewCount = syncPreview ? Object.values(preview?.entries ?? {}).filter((row) => !isDeletion(row)).length : null;
  const previewRecordings = Object.values(preview?.recordings ?? {}).filter((row) => !isDeletion(row)).length;

  return (
    <WorkspaceFrame maximized={maximized} maximizing={maximizing} cards={boot === null ? cards : []} jump={jumpToCard} unpin={toggleCardPin}>
    <div className="app-shell" data-theme={theme} data-font-size={fontSize}>
      {boot === null && (
      <header
        className="titlebar"
        onPointerDown={beginWindowDrag}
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
                onClick={() => { setSettingsOpen(false); toggleSearch(); }}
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
                aria-label={pinned ? "取消置顶" : "置顶窗口"}
                aria-pressed={pinned}
              >
                <span className="window-pin-icon">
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
            onClick={() => { if (isTauri()) void getCurrentWindow().minimize(); }}
            title="最小化"
            aria-label="最小化"
          >
            <FigIcon name="window-minimize" className="window-sys-icon" />
          </button>
          <button
            type="button"
            className="window-btn"
            onClick={() => void toggleWorkspaceSize()}
            title={maximized ? "还原" : "最大化"}
            aria-label={maximized ? "还原" : "最大化"}
          >
            {maximized ? <RestoreIcon /> : <FigIcon name="window-maximize" className="window-sys-icon" />}
          </button>
          <button
            type="button"
            className="window-btn close"
            onClick={() => { if (isTauri()) void setWorkspaceVisible(false); }}
            title="最小化到托盘"
            aria-label="最小化到托盘"
          >
            <FigIcon name="window-close" className="window-sys-icon" />
          </button>
        </div>
      </header>
      )}

      {boot === null && recording.active && (settingsOpen || tab !== "recording") && (
        <RecordingPreview recording={recording} mic={mic} devices={microphones} onMic={setMic}
          icon={<FigIcon name="secondary-recording-mic" />} compact onEnd={recording.end} />
      )}

      {boot === null && !settingsOpen && searchOpen && (
        <SearchBar
          cards={cards}
          onSelect={(id) => { jumpToCard(id); setSearchOpen(false); setSearchQuery(""); }}
          query={searchQuery}
          onQuery={setSearchQuery}
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery("");
          }}
          inputRef={searchInputRef}
        />
      )}

      {loadingFolder ? <main className="content-stage" role="status">正在打开本地数据…</main> : boot !== null ? (
        <main
          className="content-stage boot-stage"
          onPointerDown={beginWindowDrag}
        >
          <BootFlow
            boot={boot}
            accountName={accountName}
            activeFolder={activeFolder}
            onNavigate={setBoot}
            onBackToRecovery={() => goRecovery(recoveryReason)}
            onReopenSwitch={() => {
              setBoot(null);
              openSwitch();
            }}
            onFolderReady={handleFolderReady}
            onRegisterFolder={registerFolder}
            showToast={showToast}
          />
        </main>
      ) : (
        <>
          {!settingsOpen && (
          <nav className="primary-nav">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={visibleTab === t.id ? "active" : ""}
                onClick={() => switchTab(t.id)}
                title={t.label}
                aria-label={t.label}
                aria-pressed={visibleTab === t.id}
              >
                <NavIcon paths={t.paths} />
              </button>
            ))}
          </nav>
          )}
          <main className={settingsOpen ? "content-stage settings-stage" : "content-stage"}>
            {settingsOpen ? (
              <SettingsPage
                phoneSyncEnabled={phoneSyncEnabled}
                onPhoneSyncEnabled={(enabled) => {
                  phoneSyncEnabledRef.current = enabled;
                  setPhoneSyncEnabled(enabled);
                }}
                theme={theme}
                onTheme={setTheme}
                fontSize={fontSize}
                onFontSize={setFontSize}
                reviewFreq={reviewFreq}
                onReviewFreq={setReviewFreq}
                shortcuts={shortcuts}
                onShortcut={(id, combo) => setShortcuts({ ...shortcuts, [id]: combo })}
                key={voiceScope ?? cardsKey}
                asrProvider={asrProvider}
                tencentAsr={tencentAsr}
                speechSetup={speechSetup}
                recordingFolder={activeFolder}
                testRecordings={recording.recordings}
                onSaveSpeech={saveSpeech}
                aiScope={voiceScope}
                aiState={aiState}
                onAiState={setAiState}
                mic={mic}
                onMic={setMic}
                microphones={microphones}
                speaker={speaker}
                onSpeaker={setSpeaker}
                recFolder={recFolder}
                onRecFolder={(path) => saveVoice({ recFolder: path })}
                showToast={showToast}
                backupBusy={folderBusy}
                onExport={(kind) => void runFolderOperation(async () => {
                  const selected = cards.filter((card) => !card.deletedAt && (!kind || card.kind === kind));
                  if (!selected.length) { showToast("没有内容可以导出"); return; }
                  if (await exportCards(selected, kind === "memos" ? "便签" : kind === "notes" ? "笔记" : "全部内容", "md")) showToast("导出成功");
                })}
                onBackup={backupAccount}
                onRestore={restoreAccount}
              />
            ) : null}
            <div hidden={settingsOpen}>
              <TabContent
                key={cardsKey}
                tab={visibleTab}
                sub={sub}
                onSub={onSub}
                onExport={() => showToast("没有内容可以导出")}
                showToast={showToast}
                mic={mic}
                onMic={setMic}
                microphones={microphones}
                recording={recording}
                recordingList={<RecordingList recording={recording} folder={activeFolder} sub={sub}
                  asr={activeAsr} tencent={tencentAsr} doubao={doubaoAsr} summary={summary} notice={showToast} saveNote={saveRecordingNote}
                  onConnect={(provider) => { setSpeechSetup(provider); setSettingsOpen(true); }} />}
                localCards={(visibleTab === "memos" || visibleTab === "notes") ?
                  <CardsPane scope={cardsKey} kind={visibleTab} sub={sub} cards={cards} failed={cardsFailed} selected={selectedCard} aiEngine={summary}
                    select={setSelectedCard} close={() => { setSelectedCard(null); if (sub === "new") onSub("new"); }}
                    save={saveCard} togglePin={toggleCardPin} toggleFloat={toggleFloat} floats={floats} clearTrash={(ids) => {
                      try { removeTrashedCards(cardsKey, visibleTab, ids); return true; }
                      catch { showToast("清空回收站失败"); return false; }
                    }} /> : null}
              />
            </div>
          </main>
          <BottomBar
            accountName={accountName}
            folderName={activeFolder ? folderNameOf(activeFolder) : ""}
            avatarDataUrl={avatarDataUrl}
            loggedIn={loggedIn}
            message={bbMessage}
            onMessageDone={() => setBbMessage(null)}
            onOpenLogin={() => {
              setLoginEmail(cloudSync?.account ?? nutstoreAccount ?? "");
              setSyncSpace(cloudSync?.space ?? "default");
              setLoginSecret("");
              setSyncError("");
              setDialog("login");
            }}
            onSync={openSync}
            syncStatus={syncBusy ? "坚果云处理中…" : loggedIn && cloudSync?.lastSync
              ? `已同步 ${new Date(cloudSync.lastSync).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
              : loggedIn ? "坚果云 · 待同步" : ""}
            onOpenRename={() => {
              setRenameName(accountName);
              setDialog("rename");
            }}
            onOpenAvatar={() => avatarFileRef.current?.click()}
            onOpenSwitch={openSwitch}
            onLogout={() => setDialog("logout")}
            onLogoutAccount={() => setDialog("logoutAccount")}
          />
          {boot === null && <BrowserCardWindows save={saveFloat} cards={cards} floats={floats} close={closeFloat} jump={jumpToCard} unpin={toggleCardPin} />}
        </>
      )}

      <button className="dock-peek" type="button" aria-label="展开闪念"
        onPointerMove={() => { if (!isMovingWindow()) void revealDockedWindow(); }}
        onClick={() => void revealDockedWindow()} />

      {toast && (
        <div key={toast.id} className="toast">
          {toast.text}
        </div>
      )}

      <input type="file" ref={avatarFileRef} hidden accept="image/*" onChange={(event) => {
        onAvatarFile(event.currentTarget.files?.[0]);
        event.currentTarget.value = "";
      }} />

      {captionSetupOpen && recording.active && (
        <Modal onClose={() => finishCaptionSetup()} className="caption-connection-dialog">
          <SpeechConnection provider="tencent-flash" active={asrProvider} tencent={tencentAsr}
            captionSetup cancel={() => finishCaptionSetup()}
            saved={(config) => { saveSpeech(config, false); finishCaptionSetup(config); }} />
        </Modal>
      )}

      {dialog === "login" && (
        <Modal onClose={closeAccountDialog} className="account-dialog">
          <span className="account-dialog-icon"><FeatherIcon kind="login" /></span>
          <div className="confirm-title">登录坚果云</div>
          <p className="confirm-text">使用坚果云 WebDAV。每台设备填写一次邮箱和应用密码。</p>
          <form onSubmit={(event) => { event.preventDefault(); loginFromMenu(); }}>
            <div className="account-login-label"><label htmlFor="account-login-email">邮箱</label><a href="https://www.jianguoyun.com" target="_blank" rel="noopener noreferrer">去坚果云注册</a></div>
            <input className="boot-input" id="account-login-email" value={loginEmail} autoComplete="off" onChange={(event) => setLoginEmail(event.target.value)} />
            <label className="account-field-label" htmlFor="account-login-secret">应用密码</label>
            <input className="boot-input" id="account-login-secret" value={loginSecret} type="password" placeholder="坚果云生成的应用密码" autoComplete="off" onChange={(event) => setLoginSecret(event.target.value)} />
            <label className="account-field-label" htmlFor="account-sync-space">同步空间</label>
            <input className="boot-input" id="account-sync-space" value={syncSpace} maxLength={48}
              disabled={syncBusy || !!cloudSync?.remoteId} onChange={(event) => setSyncSpace(event.target.value)} />
            <p className="engine-note">同一账户的两台设备使用相同的空间名称，通常保留 default。</p>
            {syncError && <p className="recording-error" role="alert">{syncError}</p>}
            <div className="modal-actions">
              <button className="btn-primary" type="submit" disabled={syncBusy}>{syncBusy ? "正在连接…" : "测试并连接"}</button>
              <button className="btn-ghost" type="button" onClick={closeAccountDialog}>取消</button>
            </div>
          </form>
        </Modal>
      )}

      {dialog === "rename" && (
        <Modal onClose={closeAccountDialog} className="account-dialog">
          <span className="account-dialog-icon"><FeatherIcon kind="edit" /></span>
          <div className="confirm-title">修改用户名</div>
          <p className="confirm-text">保存后底栏同步更新。</p>
          <form onSubmit={(event) => {
            event.preventDefault();
            const name = renameName.trim();
            if (!name) { showToast("先填一个名字"); return; }
            setAccountName(name);
            if (activeFolder && folders[activeFolder]) {
              setFolders({ ...folders, [activeFolder]: { ...folders[activeFolder], accountName: name } });
            }
            closeAccountDialog();
          }}>
            <label className="account-field-label" htmlFor="account-rename">用户名</label>
            <input className="boot-input" id="account-rename" value={renameName} maxLength={12} autoFocus onFocus={(event) => event.currentTarget.select()} onChange={(event) => setRenameName(event.target.value)} />
            <div className="modal-actions">
              <button type="submit" className="btn-primary">保存</button>
              <button type="button" className="btn-ghost" onClick={closeAccountDialog}>取消</button>
            </div>
          </form>
        </Modal>
      )}

      {dialog === "avatar" && avatarPreview && (
        <Modal onClose={closeAccountDialog} className="account-dialog">
          <AvatarCrop source={avatarPreview} cancel={closeAccountDialog} save={(data) => {
            setAvatarDataUrl(data);
            if (activeFolder && folders[activeFolder]) {
              setFolders({ ...folders, [activeFolder]: { ...folders[activeFolder], avatar: data } });
            }
            closeAccountDialog();
          }} />
        </Modal>
      )}

      {dialog === "switch" && (
        <Modal onClose={closeAccountDialog} className="account-dialog">
          <span className="account-dialog-icon"><FeatherIcon kind="folder" /></span>
          <div className="confirm-title">切换本地数据目录？</div>
          <label className="account-field-label" htmlFor="switch-account">本机已有账号</label>
          <select id="switch-account" className="device-select" value={switchPending ?? ""} onChange={(event) => {
            if (event.target.value === "|browse|") chooseExistingAccount();
            else setSwitchPending(event.target.value || null);
          }}>
            {Object.values(folders).filter((folder) => folder.kind === "shimmer").map((folder) =>
              <option key={folder.path} value={folder.path}>{folder.accountName} · {folder.path}{folder.path === activeFolder ? "（当前）" : ""}</option>)}
            {!switchPending && <option value="">还没有本机账号，先新建一个</option>}
            {switchPicked && !folders[switchPicked.path] && <option value={switchPicked.path}>{switchPicked.accountName} · {switchPicked.path}</option>}
            {isTauri() && <option value="|browse|" disabled={folderBusy}>选择其他目录…</option>}
          </select>
          <div className="switch-new">
            <span>本机没有记录，或想换个新位置？</span>
            <button type="button" className="btn-ghost" onClick={() => { closeAccountDialog(); setBoot({ page: "newFolder", from: "switch" }); }}>新建</button>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-primary" disabled={!switchPending || folderBusy} onClick={applySwitch}>确认切换</button>
            <button type="button" className="btn-ghost" onClick={closeAccountDialog}>取消</button>
          </div>
        </Modal>
      )}

      {dialog === "logout" && (
        <ConfirmDialog
          title="退出登录？"
          icon={<FeatherIcon kind="logout" />}
          text="退出后同步会停，数据还在本地。"
          confirmLabel="退出登录"
          onConfirm={exitNutstoreLogin}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog === "logoutAccount" && (
        <ConfirmDialog
          title="退出账号？"
          icon={<FeatherIcon kind="logout" />}
          text="确定要退出吗？本地账号和坚果云（如果已登录）会一起退出，退出后回到欢迎页。"
          confirmLabel="确认退出"
          onConfirm={exitAccount}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog === "sync" && (
        <Modal onClose={closeAccountDialog} className="account-dialog">
          <div className="confirm-title">{syncPreview ? "确认首次同步" : "坚果云同步"}</div>
          <p className="confirm-text">同步空间 {cloudSync?.space}</p>
          {cloudSync?.lastSync && <p className="engine-note">上次同步 {new Date(cloudSync.lastSync).toLocaleString("zh-CN")}</p>}
          {previewCount !== null && <p className="confirm-text">
            便签和笔记本地 {cards.length} 条，云端 {previewCount} 条。录音本地 {recording.recordings.length} 条，云端 {previewRecordings} 条。
          </p>}
          {syncError && <p className="recording-error" role="alert">{syncError}</p>}
          {syncDrafts.length > 0 && <>
            <p className="recording-error" role="alert">请先保存以下 {syncDrafts.length} 篇笔记，再同步。</p>
            <ul className="sync-draft-list" aria-label="未保存的笔记">
              {syncDrafts.map((draft) => {
                const title = draft.title.trim() || "未命名笔记";
                const location = draft.source === "float" ? "浮贴" : draft.source === "new" ? "新建笔记" : "主窗口";
                return <li key={`${draft.source}:${draft.id}`}>
                  <span><strong>{title}</strong><small>{location}</small></span>
                  <button type="button" className="btn-ghost" aria-label={`前往编辑 ${title}（${location}）`}
                    onClick={() => void openSyncDraft(draft)}>前往编辑</button>
                </li>;
              })}
            </ul>
          </>}
          <div className="modal-actions">
            {!cloudSync?.remoteId && !syncPreview && !syncBusy
              ? <button type="button" className="btn-primary" onClick={openSync}>重试读取云端</button>
              : <button type="button" className="btn-primary" disabled={syncBusy}
                  onClick={() => void syncNow()}>{syncBusy ? "正在同步…" : syncPreview ? "确认合并并同步" : "立即同步"}</button>}
            <button type="button" className="btn-ghost" disabled={syncBusy} onClick={closeAccountDialog}>关闭</button>
          </div>
        </Modal>
      )}

    </div>
    </WorkspaceFrame>
  );
}
