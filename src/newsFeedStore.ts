import { useSyncExternalStore } from "react";
import { readLocal, saveLocal, type Feed, type FeedContent } from "./newsData";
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
let refreshStatus = "";
let statusTimer: ReturnType<typeof setTimeout> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish() {
  for (const listener of listeners) listener();
}

const readSnapshot = () => snapshot;
export const useNewsFeedStore = () => useSyncExternalStore(subscribe, readSnapshot);
export const useNewsRefreshStatus = () => useSyncExternalStore(subscribe, () => refreshStatus);

function setRefreshStatus(message: string, expires = false) {
  clearTimeout(statusTimer);
  refreshStatus = message;
  if (expires) statusTimer = setTimeout(() => {
    refreshStatus = "";
    publish();
  }, 6000);
  publish();
}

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
  const previousStories = new Map(previous?.content?.stories?.map((story) => [story.id, story]));
  const previousMeasures = new Map(previous?.content?.measures?.map((measure) => [measure.id, measure]));
  const changes = result.failed ? 0 : (result.content?.stories?.filter((story) => {
    const old = previousStories.get(story.id);
    return !old || old.title !== story.title || old.lead !== story.lead
      || old.attribution !== story.attribution || old.originalUrl !== story.originalUrl
      || old.github?.rank !== story.github?.rank || old.github?.today !== story.github?.today
      || old.github?.stars !== story.github?.stars || old.github?.downloads !== story.github?.downloads;
  }).length ?? 0)
    + (result.content?.measures?.filter((metric) => {
      const old = previousMeasures.get(metric.id);
      return !old || old.period !== metric.period || old.value !== metric.value || old.published !== metric.published;
    }).length ?? 0);
  return { changes, failed: !!result.failed, partial: !!result.content?.partial };
}

export async function refreshNews(force = false) {
  if (snapshot.pending.size) return;
  const now = Date.now();
  const feeds = NEWS_FEEDS.filter((feed) => (force || now - (attempted.get(feed.id) ?? snapshot.feeds[feed.id]?.updated ?? 0) > CACHE_WINDOW));
  if (!feeds.length) return;
  for (const feed of feeds) attempted.set(feed.id, now);
  snapshot = { ...snapshot, pending: new Set([...snapshot.pending, ...feeds.map((feed) => feed.id)]) };
  setRefreshStatus("新闻刷新中…");
  let next = 0;
  const results: Awaited<ReturnType<typeof update>>[] = [];
  const refreshSlot = async () => {
    while (next < feeds.length) {
      const feed = feeds[next++];
      results.push(await update(feed));
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, feeds.length) }, refreshSlot));
  const changes = results.reduce((sum, result) => sum + result.changes, 0);
  const failed = results.filter((result) => result.failed).length;
  const partial = failed > 0 || results.some((result) => result.partial);
  const message = failed === results.length ? "新闻刷新失败"
    : partial ? changes ? `新增或更新 ${changes} 条 · 部分失败` : "部分新闻来源未更新"
    : changes ? `新增或更新 ${changes} 条` : "已刷新 · 暂无新内容";
  setRefreshStatus(message, true);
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
