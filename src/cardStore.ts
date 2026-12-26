import { useEffect, useState } from "react";

import { getFolderData, updateFolderData } from "./folderData";

export type CardKind = "memos" | "notes";
export type MemoLine = { text: string; done: boolean };
export type LocalCard = {
  id: string;
  kind: CardKind;
  title: string;
  updatedAt: number;
  createdAt?: number;
  reminderAt?: number;
  lines: MemoLine[];
  body: string;
  tags: string[];
  pinned?: boolean;
  favorite?: boolean;
  deletedAt?: number;
};

const changed = "shimmer-cards-changed";
export const cardsSaved = "shimmer-cards-saved";

export function cardStorageKey(folder: string | null) {
  return `shimmer.cards.v1:${folder?.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase() ?? "default"}`;
}

export function readCards(key: string): LocalCard[] {
  return getFolderData(key)?.cards ?? readLegacyCards(key);
}

export function readLegacyCards(key: string): LocalCard[] {
  const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(value)) throw new Error("Invalid card data");
  return value as LocalCard[];
}

function sharedCardState(card: LocalCard) {
  return JSON.stringify([card.title, card.body, card.lines, card.tags, card.reminderAt,
    card.deletedAt, !!card.favorite, card.kind]);
}

export function changeCard(key: string, id: string, edit: (card: LocalCard | undefined) => LocalCard | undefined) {
  const cards = readCards(key);
  const current = cards.find((card) => card.id === id);
  const result = edit(current);
  const deletions = getFolderData(key)?.cardDeletions;
  if (result && deletions && Object.hasOwn(deletions, id)) throw new Error("已永久删除的记录无法保存");
  const next = result && { ...result,
    updatedAt: current
      ? sharedCardState(current) !== sharedCardState(result)
        ? Math.max(Date.now(), current.updatedAt + 1, result.updatedAt)
        : current.updatedAt
      : result.updatedAt,
    createdAt: current?.createdAt ?? current?.updatedAt ?? result.createdAt ?? result.updatedAt };
  const updated = next ? [next, ...cards.filter((card) => card.id !== id)] : cards.filter((card) => card.id !== id);
  if (!updateFolderData(key, { cards: updated })) localStorage.setItem(key, JSON.stringify(updated));
  window.dispatchEvent(new CustomEvent(changed, { detail: key }));
  if (next?.updatedAt !== current?.updatedAt) window.dispatchEvent(new CustomEvent(cardsSaved, { detail: key }));
}

export function useLocalCards(key: string) {
  const read = () => {
    try { return { key, cards: readCards(key), failed: false }; }
    catch { return { key, cards: [], failed: true }; }
  };
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = () => setValue(read());
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) update(); };
    const local = (event: Event) => { if ((event as CustomEvent<string>).detail === key) update(); };
    update();
    window.addEventListener("storage", storage);
    window.addEventListener(changed, local);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(changed, local);
    };
  }, [key]);
  return value.key === key ? value : read();
}

export function cardTitle(card: LocalCard) {
  return card.title || (card.kind === "memos" ? card.lines.find((line) => line.text.trim())?.text || "无标题便签" : "无标题笔记");
}

export function removeTrashedCards(key: string, kind: CardKind, ids: string[]) {
  const cards = readCards(key);
  const removed = new Set(cards.filter((card) => card.kind === kind && !!card.deletedAt && ids.includes(card.id)).map((card) => card.id));
  const updated = cards.filter((card) => !removed.has(card.id));
  const now = Date.now();
  const cardDeletions = { ...getFolderData(key)?.cardDeletions,
    ...Object.fromEntries(cards.filter((card) => removed.has(card.id))
      .map((card) => [card.id, Math.max(now, card.updatedAt + 1)])) };
  if (!updateFolderData(key, { cards: updated, cardDeletions })) localStorage.setItem(key, JSON.stringify(updated));
  window.dispatchEvent(new CustomEvent(changed, { detail: key }));
  if (removed.size) window.dispatchEvent(new CustomEvent(cardsSaved, { detail: key }));
}
