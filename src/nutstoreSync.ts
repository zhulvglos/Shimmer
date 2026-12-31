import type { LocalCard } from "./cardStore";
import { isCard } from "./folderData";
import type { SavedRecording } from "./recordings";

export type CloudSync = { account: string; space: string; remoteId?: string; base?: Record<string, string | null>; lastSync?: number; cleanedAudio?: string[] };
export type SyncFile = { body: string | null; etag: string | null };
export type RecordingData = Omit<SavedRecording, "path"> & { updatedAt: number; audio: string };
export type Deletion = { removedAt: number; audio?: string };
type LiveRecord = LocalCard | RecordingData;
export type Entries<T extends LiveRecord> = Record<string, T | Deletion | null>;
export type Snapshot = { version: 1 | 2; id: string; entries: Entries<LocalCard>; recordings?: Entries<RecordingData> };

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const audioKey = /^[a-f0-9-]{36}-[a-f0-9]{64}$/;
export const isDeletion = (record: LiveRecord | Deletion | null): record is Deletion | null => record === null || "removedAt" in record;

// Permanent card deletions outlive edits on another device, even with clock skew.
export function newestCardDeletion(ours: LocalCard | Deletion | null, theirs: LocalCard | Deletion | null): Deletion | undefined {
  const left = ours && isDeletion(ours) ? ours : undefined;
  const right = theirs && isDeletion(theirs) ? theirs : undefined;
  return left && (!right || left.removedAt > right.removedAt) ? left : right;
}

export function retainCardDeletions(entries: Entries<LocalCard>, previous?: Record<string, number>) {
  let retained: Record<string, number> | undefined;
  for (const [id, entry] of Object.entries(entries)) {
    if (!entry || !isDeletion(entry)) continue;
    const known = previous && Object.hasOwn(previous, id) ? previous[id] : 0;
    if (entry.removedAt <= known) continue;
    retained ??= Object.assign(Object.create(null), previous) as Record<string, number>;
    retained[id] = entry.removedAt;
  }
  return retained ?? previous;
}

function checkEntries(value: unknown, test: (value: unknown, id: string) => boolean) {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([id, record]) => typeof id === "string" && !!id &&
      (record === null || (typeof record === "object" && !!record && "removedAt" in record
        ? Number.isSafeInteger((record as Deletion).removedAt) && (record as Deletion).removedAt > 0 &&
          ((record as Deletion).audio === undefined || audioKey.test((record as Deletion).audio!))
        : test(record, id))));
}

function isRecording(value: unknown, id: string) {
  const row = value as RecordingData | null;
  const segments = (items: unknown) => items === undefined || (Array.isArray(items) && items.every((item) =>
    !!item && typeof item.text === "string" && Number.isSafeInteger(item.startMs) && item.startMs >= 0 &&
    (item.speaker == null || typeof item.speaker === "string")));
  return !!row && uuid.test(id) && row.id === id && typeof row.deleted === "boolean" &&
    Number.isSafeInteger(row.updatedAt) && row.updatedAt > 0 && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0 &&
    Number.isSafeInteger(row.duration) && row.duration >= 0 && typeof row.audio === "string" && audioKey.test(row.audio) &&
    segments(row.transcriptSegments) && segments(row.liveCaptions) &&
    [row.title, row.transcript, row.summary, row.transcriptModel, row.transcriptionError, row.transcriptionWarning]
      .every((text) => text == null || typeof text === "string");
}

export function readSnapshot(file: SyncFile): Snapshot | null {
  if (file.body === null) return null;
  const data = JSON.parse(file.body) as Snapshot | null;
  if ((data?.version !== 1 && data?.version !== 2) || typeof data.id !== "string" || !uuid.test(data.id) ||
      !checkEntries(data.entries, (card, id) => isCard(card) && card.id === id) ||
      (data.version === 2 && (!checkEntries(data.recordings, isRecording) || Object.values(data.recordings!).includes(null)))) {
    throw new Error("云端同步文件无法识别，未覆盖任何数据");
  }
  return { version: data.version, id: data.id, entries: data.entries, recordings: data.version === 2 ? data.recordings : undefined };
}

export function localEntries(cards: LocalCard[], base: CloudSync["base"] = {}, deletedIds: readonly string[] = [],
  deletions: Record<string, number> = {}) {
  const entries: Entries<LocalCard> = Object.create(null);
  for (const card of cards) {
    const { id, kind, title, updatedAt, createdAt, reminderAt, lines, body, tags, favorite, deletedAt, meetingSource } = card;
    entries[id] = { id, kind, title, updatedAt, createdAt, reminderAt, meetingSource,
      lines: lines.map(({ text, done }) => ({ text, done })), body, tags, favorite, deletedAt };
  }
  // Older clients stored permanent deletion without a timestamp.
  for (const [id, hash] of Object.entries(base)) if (hash === null && !Object.hasOwn(entries, id)) entries[id] = null;
  for (const id of deletedIds) entries[id] = null;
  for (const [id, removedAt] of Object.entries(deletions)) entries[id] = { removedAt };
  return entries;
}

function canonical(record: LiveRecord | Deletion): string {
  if ("removedAt" in record) return JSON.stringify([record.removedAt, record.audio]);
  if ("audio" in record) {
    // Native reads and remote snapshots both pass through the same metadata schema.
    const { id, audio, updatedAt, createdAt, duration, title, transcript, summary, deleted, transcriptModel,
      transcriptSegments, liveCaptions, hadLiveCaptions, transcribeFailed, transcriptionError, transcriptionWarning } = record;
    const segments = (items: typeof transcriptSegments) => items?.length ? items.map(({ text, startMs, speaker }) => [text, startMs, speaker]) : null;
    return JSON.stringify([id, audio, updatedAt, createdAt, duration, title, transcript, summary, deleted, transcriptModel,
      segments(transcriptSegments), segments(liveCaptions), !!hadLiveCaptions, !!transcribeFailed, transcriptionError, transcriptionWarning,
      ...(record.meeting || record.recordedLocal ? [record.meeting,record.recordedLocal] : [])]);
  }
  return JSON.stringify([record.id, record.kind, record.title, record.createdAt, record.updatedAt, record.reminderAt,
    record.deletedAt, record.favorite, record.body, record.lines.map(({ text, done }) => [text, done]), record.tags, ...(record.meetingSource ? [record.meetingSource] : [])]);
}

async function hash(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export async function fingerprints<T extends LiveRecord>(entries: Entries<T>) {
  return Object.fromEntries(await Promise.all(Object.entries(entries)
    .map(async ([id, entry]) => [id, entry === null ? null : await hash(canonical(entry))] as const)));
}

const revision = (entry: LiveRecord | Deletion | null) => entry === null ? Infinity
  : "removedAt" in entry ? entry.removedAt : entry.updatedAt;

function conflictUuid(hash: string) {
  return [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16),
    "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}

export function mergeCardEntries(local: Entries<LocalCard>, remote: Entries<LocalCard>, base?: CloudSync["base"]) {
  return mergeEntries(local, remote, base, newestCardDeletion);
}

export async function mergeEntries<T extends LiveRecord>(local: Entries<T>, remote: Entries<T>, base: CloudSync["base"] = {},
  permanentDeletion?: (ours: T | Deletion | null, theirs: T | Deletion | null) => Deletion | undefined) {
  const [localHashes, remoteHashes] = await Promise.all([fingerprints(local), fingerprints(remote)]);
  const entries: Entries<T> = Object.assign(Object.create(null), remote);
  let conflicts = 0;
  for (const [id, ours] of Object.entries(local)) {
    const theirs = Object.hasOwn(remote, id) ? remote[id] : undefined;
    const localHash = localHashes[id];
    const remoteHash = remoteHashes[id];
    const previous = Object.hasOwn(base, id) ? base[id] : undefined;
    if (theirs === undefined) { entries[id] = ours; continue; }
    if (localHash === remoteHash) continue;
    const deleted = permanentDeletion?.(ours, theirs);
    if (deleted) { entries[id] = deleted; continue; }
    // A missing local record inferred from an old snapshot must preserve a cloud deletion's actual time.
    if (ours === null && isDeletion(theirs)) continue;
    if (isDeletion(ours) || isDeletion(theirs)) {
      const candidate = revision(ours) > revision(theirs) || (revision(ours) === revision(theirs) && isDeletion(ours)) ? ours : theirs;
      const other = candidate === ours ? theirs : ours;
      entries[id] = candidate && "removedAt" in candidate && !candidate.audio && other && "audio" in other
        ? { ...candidate, audio: other.audio } : candidate;
      continue;
    }
    if (revision(ours) > revision(theirs)) { entries[id] = ours; continue; }
    if (revision(ours) < revision(theirs) || localHash === previous) continue;
    if (remoteHash === previous) { entries[id] = ours; continue; }
    const conflictId = "audio" in ours ? conflictUuid(localHash!) : "conflict-" + localHash;
    if (!Object.hasOwn(entries, conflictId) && !Object.hasOwn(local, conflictId)) {
      entries[conflictId] = { ...ours, id: conflictId, title: (ours.title || "未命名录音") + "（同步冲突）" };
      conflicts++;
    }
  }
  return { entries, conflicts };
}

export function syncCards(entries: Entries<LocalCard>, local: LocalCard[]) {
  const pins = new Set(local.filter((card) => card.pinned).map((card) => card.id));
  return Object.values(entries).flatMap((card) =>
    isDeletion(card) ? [] : [{ ...card, pinned: !card.deletedAt && pins.has(card.id) }]);
}
