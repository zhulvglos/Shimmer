import type { LocalCard } from "./cardStore";
import { isCard } from "./folderData";

export type CloudSync = { account: string; space: string; remoteId?: string; base?: Record<string, string | null>; lastSync?: number };
export type SyncFile = { body: string | null; etag: string | null };
type Entry = LocalCard | null;
export type Snapshot = { version: 1; id: string; entries: Record<string, Entry> };

export function readSnapshot(file: SyncFile): Snapshot | null {
  if (file.body === null) return null;
  const data = JSON.parse(file.body) as Snapshot | null;
  if (data?.version !== 1 || typeof data.id !== "string" || !/^[a-f0-9-]{36}$/i.test(data.id) ||
      !data.entries || typeof data.entries !== "object" || Array.isArray(data.entries) ||
      !Object.entries(data.entries).every(([key, value]) => key.length > 0 && (value === null || (isCard(value) && value.id === key)))) {
    throw new Error("云端同步文件无法识别，未覆盖任何数据");
  }
  return data;
}

export function localEntries(cards: LocalCard[], base: CloudSync["base"] = {}, deletedIds: readonly string[] = []) {
  const entries: Record<string, Entry> = Object.create(null);
  for (const card of cards) {
    const { id, kind, title, updatedAt, createdAt, reminderAt, lines, body, tags, favorite, deletedAt } = card;
    entries[id] = { id, kind, title, updatedAt, createdAt, reminderAt,
      lines: lines.map(({ text, done }) => ({ text, done })), body, tags, favorite, deletedAt };
  }
  for (const id of Object.keys(base)) if (!(id in entries)) entries[id] = null;
  for (const id of deletedIds) entries[id] = null;
  return entries;
}

function canonical(card: LocalCard) {
  return JSON.stringify([card.id, card.kind, card.title, card.createdAt, card.updatedAt, card.reminderAt,
    card.deletedAt, card.favorite, card.body, card.lines.map(({ text, done }) => [text, done]), card.tags]);
}

async function hash(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export async function fingerprints(entries: Record<string, Entry>) {
  return Object.fromEntries(await Promise.all(Object.entries(entries)
    .map(async ([id, entry]) => [id, entry === null ? null : await hash(canonical(entry))] as const)));
}

export async function mergeEntries(local: Record<string, Entry>, remote: Record<string, Entry>, base: CloudSync["base"] = {}) {
  const [localHashes, remoteHashes] = await Promise.all([fingerprints(local), fingerprints(remote)]);
  const entries: Record<string, Entry> = Object.assign(Object.create(null), remote);
  let conflicts = 0;
  for (const [id, ours] of Object.entries(local)) {
    const theirs = Object.hasOwn(remote, id) ? remote[id] : undefined;
    const localHash = localHashes[id];
    const previous = Object.hasOwn(base, id) ? base[id] : undefined;
    if (theirs === undefined) entries[id] = ours;
    else if (ours === null || theirs === null) entries[id] = null;
    else if (localHash === remoteHashes[id] || localHash === previous) continue;
    else if (remoteHashes[id] === previous) entries[id] = ours;
    else if (ours.deletedAt || theirs.deletedAt) {
      // Preserve both variants, with both in the trash until a user restores one.
      entries[id] = { ...theirs, deletedAt: theirs.deletedAt ?? ours.deletedAt };
      const conflictId = "conflict-" + localHash;
      if (!Object.hasOwn(entries, conflictId) && !Object.hasOwn(local, conflictId)) {
        entries[conflictId] = { ...ours, id: conflictId, deletedAt: ours.deletedAt ?? theirs.deletedAt, title: ours.title + "（同步冲突）" };
        conflicts++;
      }
    } else {
      const conflictId = "conflict-" + localHash;
      if (!Object.hasOwn(entries, conflictId) && !Object.hasOwn(local, conflictId)) {
        entries[conflictId] = { ...ours, id: conflictId, title: ours.title + "（同步冲突）" };
        conflicts++;
      }
    }
  }
  return { entries, conflicts };
}

export function syncCards(entries: Record<string, Entry>, local: LocalCard[]) {
  const pins = new Set(local.filter((card) => card.pinned).map((card) => card.id));
  return Object.values(entries).flatMap((card) => card ? [{ ...card, pinned: !card.deletedAt && pins.has(card.id) }] : []);
}
