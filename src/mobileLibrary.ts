import type { LocalCard } from "./cardStore";
import { fingerprints, isDeletion, localEntries, readSnapshot, type Entries } from "./nutstoreSync";

export type LibraryBinding = { id: string; base: Awaited<ReturnType<typeof fingerprints<LocalCard>>> };
type LibrarySnapshot = { id: string; revision: number; entries: Entries<LocalCard> };
type LibraryState = { entries: Entries<LocalCard>; base: LibraryBinding["base"] };

export const mobileSandbox = import.meta.env.DEV && import.meta.env.VITE_SHIMMER_MOBILE_SANDBOX === "1";
// The CloudBase environment id and mobile site are public client
// configuration (not credentials); baking them in lets the formal Windows
// build enable mobile sync without build-time variables. Env vars still
// override for other environments.
export const cloudBaseEnv = import.meta.env.VITE_SHIMMER_CLOUDBASE_ENV?.trim() || "shimmer-sync-test-d9dcpb8d04aab9";
export const cloudMobile = !mobileSandbox && Boolean(cloudBaseEnv);
export const windowsSyncTest = import.meta.env.VITE_SHIMMER_WINDOWS_SYNC_TEST === "1";
export const mobileEnabled = mobileSandbox || cloudMobile;
export const mobilePage = () => new URL("?mobile=1",
  import.meta.env.VITE_SHIMMER_MOBILE_SITE || "https://shimmer-sync-test-d9dcpb8d04aab9-1412427152.tcloudbaseapp.com/").href;

export async function signInMobile(identity: string, password: string) {
  if (!cloudMobile) return identity.trim();
  const { signInCloudMobile } = await import("./cloudMobileLibrary");
  await signInCloudMobile(identity.trim(), password);
  return "cloudbase";
}

export async function sendMobileEmailCode(email: string) {
  const { sendEmailCode } = await import("./cloudMobileLibrary");
  return sendEmailCode(email.trim());
}

export async function registerMobile(email: string, password: string, verificationId: string, code: string) {
  const { registerCloudMobile } = await import("./cloudMobileLibrary");
  await registerCloudMobile(email.trim(), password, verificationId, code);
  return "cloudbase";
}

export async function resetMobilePassword(email: string, password: string, verificationId: string, code: string) {
  const { resetCloudMobilePassword } = await import("./cloudMobileLibrary");
  await resetCloudMobilePassword(email.trim(), password, verificationId, code);
  return "cloudbase";
}

export async function signOutMobile() {
  if (cloudMobile) await (await import("./cloudMobileLibrary")).signOutCloudMobile();
}
const imageSelector = "img,[data-note-image]";
const imageMarker = "data-sync-image";

export function hasImagePlaceholders(body: string) {
  return body.includes(imageMarker);
}

function textBody(body: string) {
  const template = document.createElement("template");
  template.innerHTML = body;
  for (const image of template.content.querySelectorAll(imageSelector)) {
    const placeholder = document.createElement("span");
    placeholder.setAttribute(imageMarker, "");
    placeholder.textContent = "[图片]";
    image.replaceWith(placeholder);
  }
  return template.innerHTML;
}

export function mobileEntries(cards: LocalCard[], deletedIds?: string[], deletions?: Record<string, number>) {
  return localEntries(cards.map((card) => ({ ...card, body: textBody(card.body) })), {}, deletedIds, deletions);
}

export function restoreLocalImages(cards: LocalCard[], previous: LocalCard[], sources: Map<string, string>) {
  const byId = new Map(previous.map((card) => [card.id, card]));
  return cards.map((card) => {
    const original = byId.get(sources.get(card.id) ?? card.id);
    return original && textBody(original.body) === card.body ? { ...card, body: original.body } : card;
  });
}

class StaleRevision extends Error {}

async function requestLibrary(code: string, changes?: Pick<LibrarySnapshot, "revision" | "entries">): Promise<LibrarySnapshot> {
  let payload: unknown;
  if (cloudMobile) {
    const { callCloudMobile } = await import("./cloudMobileLibrary");
    const response = await callCloudMobile(changes);
    if (!response || typeof response !== "object" || !("status" in response)) throw new Error("无法读取云端同步结果");
    if (response.status === 409) throw new StaleRevision();
    if (response.status === 401) throw new Error("请重新登录闪念账号");
    if (response.status !== 200 || !("snapshot" in response)) throw new Error("手机同步暂不可用");
    payload = response.snapshot;
  } else {
    if (!mobileSandbox) throw new Error("手机同步测试环境未启用");
    const response = await fetch("/api/mobile-library", {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      method: changes ? "PUT" : "GET",
      headers: { Authorization: `Bearer ${code}`, "Content-Type": "application/json" },
      body: changes && JSON.stringify(changes),
    });
    if (response.status === 409) throw new StaleRevision();
    if (response.status === 401) throw new Error("测试访问码无效");
    if (!response.ok) throw new Error("手机同步暂不可用");
    payload = await response.json();
  }
  if (!payload || typeof payload !== "object" || !("revision" in payload) ||
      typeof payload.revision !== "number" || !Number.isSafeInteger(payload.revision) || payload.revision < 0) {
    throw new Error("云端版本无法识别");
  }
  const snapshot = readSnapshot({ body: JSON.stringify(payload), etag: null });
  if (!snapshot) throw new Error("云端笔记无法读取");
  return { id: snapshot.id, revision: payload.revision, entries: snapshot.entries };
}

export const openMobileLibrary = (code: string) => requestLibrary(code);

export async function reconcileMobileLibrary(local: LibraryState, remote: Entries<LocalCard>) {
  const [localHashes, remoteHashes] = await Promise.all([fingerprints(local.entries), fingerprints(remote)]);
  const entries: Entries<LocalCard> = Object.assign(Object.create(null), remote);
  const sources = new Map<string, string>();

  for (const [id, ours] of Object.entries(local.entries)) {
    const theirs = Object.hasOwn(remote, id) ? remote[id] : undefined;
    if (theirs === undefined) { entries[id] = ours; continue; }
    if (localHashes[id] === remoteHashes[id] || localHashes[id] === local.base[id]) continue;
    // Keep an explicit permanent deletion across devices, including a stale edit of the same card.
    if (ours && isDeletion(ours) && (!theirs || !isDeletion(theirs) || ours.removedAt > theirs.removedAt)) {
      entries[id] = ours;
      continue;
    }
    if (theirs && isDeletion(theirs)) continue;
    if (remoteHashes[id] === local.base[id]) { entries[id] = ours; continue; }

    // Keep the cloud ID stable. Concurrent edits get a repeatable copy ID, even on retry.
    if (isDeletion(ours)) {
      if (!isDeletion(theirs)) {
        entries[id] = { ...theirs, deletedAt: theirs.deletedAt ?? Date.now() };
      }
      continue;
    }
    const copyId = `conflict-${localHashes[id]}`;
    if (!Object.hasOwn(entries, copyId)) {
      entries[copyId] = { ...ours, id: copyId, title: `${ours.title || "未命名"}（同步冲突）` };
    }
    const copy = entries[copyId];
    if (!isDeletion(copy) && copy.body === ours.body) sources.set(copyId, id);
  }
  return { entries, sources };
}

export async function syncMobileLibrary(
  code: string,
  libraryId: string | undefined,
  readLocal: () => LibraryState,
  commit: (result: Awaited<ReturnType<typeof reconcileMobileLibrary>>, binding: LibraryBinding) => Promise<void>,
  initialRemote?: LibrarySnapshot,
) {
  let expectedId = libraryId;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = attempt === 0 && initialRemote ? initialRemote : await requestLibrary(code);
    expectedId ??= remote.id;
    if (remote.id !== expectedId) throw new Error("云端笔记库已变更，请重新确认连接");
    const start = readLocal();
    const merged = await reconcileMobileLibrary(start, remote.entries);
    const startBase = await fingerprints(start.entries);
    let saved: LibrarySnapshot;
    try {
      saved = JSON.stringify(merged.entries) === JSON.stringify(remote.entries) ? remote
        : await requestLibrary(code, { revision: remote.revision, entries: merged.entries });
    } catch (error) {
      if (error instanceof StaleRevision) continue;
      throw error;
    }
    if (saved.id !== expectedId) throw new Error("云端笔记库已变更，请重新确认连接");
    const base = await fingerprints(saved.entries);
    // Applying an in-flight response must also preserve any newly saved local edits.
    let latest: LibraryState;
    let result: Awaited<ReturnType<typeof reconcileMobileLibrary>>;
    do {
      latest = readLocal();
      result = await reconcileMobileLibrary({ entries: latest.entries, base: startBase }, saved.entries);
    } while (JSON.stringify(readLocal().entries) !== JSON.stringify(latest.entries));
    merged.sources.forEach((original, copy) => result.sources.set(copy, original));
    await commit(result, { id: saved.id, base });
    return;
  }
  throw new Error("两端正在保存，请稍后再点同步");
}
