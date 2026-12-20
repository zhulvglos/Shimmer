import { invoke } from "@tauri-apps/api/core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { LocalCard } from "./cardStore";
import type { LibraryBinding } from "./mobileLibrary";
import type { CloudSync } from "./nutstoreSync";
import { imageData } from "./InlineImage";

export type AccountProfile = { accountName: string; avatar: string | null; nutstoreAccount: string | null };
export type AccountTab = "memos" | "notes" | "recording" | "news";
export type AccountView = { tab: AccountTab; sub: Record<AccountTab, string>; selected?: string | null };
export type FolderData = {
  version: 1;
  accountId?: string;
  profile: AccountProfile;
  view: AccountView;
  cards: LocalCard[];
  cloudSync?: CloudSync;
  mobileLibrary?: LibraryBinding;
  deletedCardIds?: string[];
  cardDeletions?: Record<string, number>;
};

const tabs: AccountTab[] = ["memos", "notes", "recording", "news"];
const maxBytes = 96 * 1024 * 1024;
const folders = new Map<string, { path: string; data: FolderData; pending: Promise<void> }>();
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function isCard(card: unknown): card is LocalCard {
  return isObject(card) && typeof card.id === "string" && card.id.length > 0 &&
    (card.kind === "memos" || card.kind === "notes") && typeof card.title === "string" &&
    Number.isFinite(card.updatedAt) && typeof card.body === "string" &&
    ["createdAt", "reminderAt", "deletedAt"].every((key) => card[key] === undefined || Number.isFinite(card[key])) &&
    ["pinned", "favorite"].every((key) => card[key] === undefined || typeof card[key] === "boolean") &&
    Array.isArray(card.lines) && card.lines.every((line) =>
      isObject(line) && typeof line.text === "string" && typeof line.done === "boolean") &&
    Array.isArray(card.tags) && card.tags.every((tag) => typeof tag === "string");
}

function readData(value: unknown): FolderData {
  if (!isObject(value) || value.version !== 1 || !isObject(value.profile) || !isObject(value.view) ||
      !Array.isArray(value.cards) || !value.cards.every(isCard) ||
      new Set(value.cards.map((card) => card.id)).size !== value.cards.length) {
    throw new Error("数据文件无效，或由更新版本的闪念创建");
  }
  const { profile, view, cards } = value;
  const sub = view.sub;
  if (typeof profile.accountName !== "string" || !profile.accountName.trim() ||
      !(profile.avatar === null || (typeof profile.avatar === "string" && imageData.test(profile.avatar))) ||
      !(profile.nutstoreAccount === null || typeof profile.nutstoreAccount === "string") ||
      !tabs.includes(view.tab as AccountTab) || !isObject(sub) || !tabs.every((tab) => typeof sub[tab] === "string") ||
      !(view.selected == null || typeof view.selected === "string")) {
    throw new Error("账号资料或界面设置无效");
  }
  const sync = value.cloudSync;
  const cloudSync = isObject(sync) && typeof sync.account === "string" &&
    typeof sync.space === "string" && /^[a-z0-9-]{1,48}$/.test(sync.space) &&
    (sync.remoteId === undefined || typeof sync.remoteId === "string") &&
    (sync.lastSync === undefined || Number.isFinite(sync.lastSync)) &&
    (sync.cleanedAudio === undefined || (Array.isArray(sync.cleanedAudio) &&
      sync.cleanedAudio.every((key) => typeof key === "string" && /^[a-f0-9-]{36}-[a-f0-9]{64}$/.test(key)))) &&
    (sync.base === undefined || (isObject(sync.base) && Object.values(sync.base).every((hash) =>
      hash === null || (typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash))))) ? sync as CloudSync : undefined;
  const deletedCardIds = Array.isArray(value.deletedCardIds) &&
    value.deletedCardIds.every((id) => typeof id === "string" && id.length > 0) ? value.deletedCardIds as string[] : undefined;
  const cardDeletions = isObject(value.cardDeletions) && Object.values(value.cardDeletions)
    .every((time) => typeof time === "number" && Number.isSafeInteger(time) && time > 0)
    ? value.cardDeletions as Record<string, number> : undefined;
  const mobile = value.mobileLibrary;
  const mobileLibrary = isObject(mobile) && typeof mobile.id === "string" && isObject(mobile.base) &&
    Object.values(mobile.base).every((hash) => hash === null || (typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash)))
    ? mobile as LibraryBinding : undefined;
  return { version: 1, cloudSync, mobileLibrary, deletedCardIds, cardDeletions, accountId: typeof value.accountId === "string" ? value.accountId : undefined, profile: profile as AccountProfile, view: view as AccountView, cards };
}

export async function openFolderData(folder: string) {
  const data = await invoke<string | null>("read_folder_data", { folder });
  return data === null ? null : readData(JSON.parse(data));
}

export function createFolderData(folder: string, data: FolderData, restore = false) {
  data.accountId ??= crypto.randomUUID();
  return invoke<void>("write_folder_data", { folder, data: JSON.stringify(data), mode: restore ? "restore" : "create" });
}

export function attachFolderData(key: string, path: string, data: FolderData) {
  folders.set(key, { path, data, pending: Promise.resolve() });
  if (!data.accountId) updateFolderData(key, { accountId: crypto.randomUUID() });
  window.dispatchEvent(new CustomEvent("shimmer-cards-changed", { detail: key }));
}

export function getFolderData(key: string) {
  return folders.get(key)?.data;
}

export function updateFolderData(key: string, changes: Partial<Omit<FolderData, "version">>) {
  const entry = folders.get(key);
  if (!entry) return false;
  entry.data = { ...entry.data, ...changes };
  entry.pending = entry.pending.catch(() => {}).then(() => invoke<void>("write_folder_data", {
    folder: entry.path, data: JSON.stringify(entry.data), mode: "update",
  }));
  void entry.pending.catch(() => window.dispatchEvent(new CustomEvent("shimmer-data-error", {
    detail: "数据目录写入失败。请检查磁盘是否可用，再保存或备份当前内容。",
  })));
  return true;
}

export async function flushFolderData(key: string) {
  const entry = folders.get(key);
  if (!entry) return;
  let pending: Promise<void>;
  do {
    pending = entry.pending;
    await pending;
  } while (entry.pending !== pending);
}

function decode(data: string) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function encode(bytes: Uint8Array) {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return btoa(parts.join(""));
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function updateImageReferences(html: string, map: (reference: string) => string) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const nodes = body.querySelectorAll("span[data-note-image]");
  if (!nodes.length) return html;
  for (const node of nodes) node.setAttribute("data-source", map(node.getAttribute("data-source") ?? ""));
  return body.innerHTML;
}

function transformImages(data: FolderData, map: (reference: string) => string): FolderData {
  return {
    ...data,
    profile: { ...data.profile, avatar: data.profile.avatar ? map(data.profile.avatar) : null },
    cards: data.cards.map((card) => card.kind === "notes" ? {
      ...card, body: updateImageReferences(card.body, map),
    } : card),
  };
}

export async function saveFolderBackup(path: string, data: FolderData) {
  const files: Record<string, Uint8Array> = {};
  const assets = new Map<string, string>();
  const exported = transformImages(data, (source) => {
    const previous = assets.get(source);
    if (previous) return previous;
    const match = imageData.exec(source);
    if (!match) throw new Error("笔记中包含无法备份的图片");
    const filename = `images/${assets.size + 1}.${match[1]}`;
    assets.set(source, filename);
    files[filename] = decode(source.slice(source.indexOf(",") + 1));
    return filename;
  });
  files["account.json"] = strToU8(JSON.stringify(exported));
  const checksums: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) checksums[name] = await digest(bytes);
  files["manifest.json"] = strToU8(JSON.stringify({
    format: "shimmer-backup", version: 1, createdAt: new Date().toISOString(), checksums,
  }));
  const archive = zipSync(files, { level: 1 });
  await invoke("write_backup_file", { path, archive: encode(archive) });
}

export async function loadFolderBackup(path: string) {
  const archive = decode(await invoke<string>("read_backup_file", { path }));
  const imagePath = /^images\/[1-9]\d{0,6}\.(png|jpeg|webp|gif|bmp)$/;
  const names = new Set<string>();
  let expandedSize = 0;
  let invalid = false;
  const files = unzipSync(archive, {
    filter: (entry) => {
      const { name, originalSize } = entry;
      expandedSize += originalSize;
      if (expandedSize > maxBytes || names.has(name) || names.size >= 10000 ||
          (name !== "manifest.json" && name !== "account.json" && !imagePath.test(name))) {
        invalid = true;
        return false;
      }
      names.add(name);
      return true;
    },
  });
  if (invalid || !files["manifest.json"] || !files["account.json"]) throw new Error("备份结构无效");
  const manifest: unknown = JSON.parse(strFromU8(files["manifest.json"]));
  if (!isObject(manifest) || manifest.format !== "shimmer-backup" || manifest.version !== 1 || !isObject(manifest.checksums)) {
    throw new Error("此备份格式暂不受支持");
  }
  const checksums = manifest.checksums;
  if (Object.keys(checksums).length !== names.size - 1) throw new Error("备份缺少文件");
  for (const name of names) {
    if (name !== "manifest.json" && checksums[name] !== await digest(files[name])) throw new Error("备份文件校验失败");
  }
  const data = JSON.parse(strFromU8(files["account.json"])) as FolderData;
  return readData(transformImages(data, (reference) => {
    const match = imagePath.exec(reference);
    if (!match || !files[reference]) throw new Error("备份缺少图片原件");
    return `data:image/${match[1]};base64,${encode(files[reference])}`;
  }));
}

export function dataErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
