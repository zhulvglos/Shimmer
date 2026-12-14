import { useSyncExternalStore } from "react";
import { readLocal, saveLocal, type Category, type Feed, type FeedContent } from "./newsData";
import { NEWS_FEEDS } from "./newsSources";

interface CachedFeed {
  content?: FeedContent;
  failed?: boolean;
  updated?: number;
}

const CACHE_KEY = "shimmer.news.feeds.v1";
const CACHE_WINDOW = 10 * 60 * 1000;
const listeners = new Set<() => void>();
const attempted = new Map<string, number>();
let snapshot = { feeds: readLocal<Record<string, CachedFeed>>(CACHE_KEY, {}), pending: new Set<string>() };

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish() {
  for (const listener of listeners) listener();
}

const readSnapshot = () => snapshot;
export const useNewsFeedStore = () => useSyncExternalStore(subscribe, readSnapshot);

function withPreviousMeasurements(previous: FeedContent | undefined, next: FeedContent): FeedContent {
  if (!previous?.measures?.length || !next.measures) return next;
  const latest = new Map(previous.measures.map((measure) => [measure.id, measure]));
  for (const measure of next.measures) {
    const saved = latest.get(measure.id);
    if (!saved || measure.period >= saved.period) latest.set(measure.id, measure);
  }
  const kept = [...latest.values()];
  return { ...next, measures: kept, partial: next.partial || kept.some((measure) =>
    !next.measures?.some((current) => current.id === measure.id && current.period === measure.period)) };
}

async function update(feed: Feed) {
  const previous = snapshot.feeds[feed.id];
  let result: CachedFeed;
  try {
    result = { content: withPreviousMeasurements(previous?.content, await feed.read()), updated: Date.now() };
  } catch {
    result = feed.id === "bbc" ? { failed: true } : { ...previous, failed: true };
  }
  const pending = new Set(snapshot.pending);
  pending.delete(feed.id);
  snapshot = { feeds: { ...snapshot.feeds, [feed.id]: result }, pending };
  saveLocal(CACHE_KEY, snapshot.feeds);
  publish();
}

export function refreshNews(category?: Category, force = false) {
  const now = Date.now();
  const feeds = NEWS_FEEDS.filter((feed) => (!category || feed.category === category) && !snapshot.pending.has(feed.id)
    && (force || now - (attempted.get(feed.id) ?? snapshot.feeds[feed.id]?.updated ?? 0) > CACHE_WINDOW));
  if (!feeds.length) return;
  for (const feed of feeds) attempted.set(feed.id, now);
  snapshot = { ...snapshot, pending: new Set([...snapshot.pending, ...feeds.map((feed) => feed.id)]) };
  publish();
  let next = 0;
  const refreshSlot = async () => {
    while (next < feeds.length) {
      const feed = feeds[next++];
      await update(feed);
    }
  };
  for (let slot = 0; slot < Math.min(6, feeds.length); slot++) void refreshSlot();
}

const TEXT_CACHE_KEY = "shimmer.news.localized.v1";
let textCache = readLocal<Record<string, string>>(TEXT_CACHE_KEY, {});
export const readNewsText = (key: string) => textCache[key];

export function saveNewsText(entries: Record<string, string>) {
  textCache = Object.fromEntries(Object.entries({ ...textCache, ...entries }).slice(-600));
  saveLocal(TEXT_CACHE_KEY, textCache);
  snapshot = { ...snapshot };
  publish();
}
