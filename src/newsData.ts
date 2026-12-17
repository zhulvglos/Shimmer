import { invoke, isTauri } from "@tauri-apps/api/core";
import type { OnlineEngine } from "./App";

export const NEWS_CATEGORIES = [
  { id: "ai", name: "AI" },
  { id: "model", name: "模型" },
  { id: "open", name: "开源" },
  { id: "economy", name: "财经" },
  { id: "finance", name: "金融" },
  { id: "politics", name: "政治" },
  { id: "design", name: "设计" },
] as const;
export type Category = typeof NEWS_CATEGORIES[number]["id"];

export interface ModelOffer {
  kind: "free" | "release";
  allowance?: string;
  deadline?: string;
  conditions?: string;
  convertsToPaid?: string;
  verified: boolean;
}

export interface GitHubRank {
  rank: number;
  today: number;
  stars: number;
  language?: string;
  downloads?: number;
}

export interface NewsStory {
  id: string;
  source: string;
  title: string;
  url: string;
  date?: string;
  lead?: string;
  originalUrl?: string;
  attribution?: string;
  rssOnly?: boolean;
  offer?: ModelOffer;
  github?: GitHubRank;
}

export interface Measure {
  id: "cpi" | "employment" | "retail" | "lpr1" | "lpr5" | "fed";
  name: string;
  value: string;
  period: string;
  published: string;
  url: string;
  direction?: "↑" | "↓" | "→";
  change?: number;
  displayValue?: string;
}

export interface FeedContent {
  stories?: NewsStory[];
  measures?: Measure[];
  partial?: boolean;
}

export interface Feed {
  id: string;
  category: Category;
  read: () => Promise<FeedContent>;
}

export interface SourceResponse {
  url: string;
  body: string;
  rssOnly?: boolean;
  lastModified?: string | null;
}

export async function readSource(address: string, source?: "aihot" | "bbc"): Promise<SourceResponse> {
  if (isTauri()) return invoke("read_news_source", { address, source });
  throw new Error("来源暂不可用");
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function saveLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full disk or restricted WebView still allows this session to use the data.
  }
}

export function httpsUrl(address: string | null | undefined, base?: string): string | undefined {
  if (!address) return;
  try {
    const url = new URL(address, base);
    if (url.protocol !== "https:" || url.username || url.password) return;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^(spm|ref_src)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return;
  }
}

export const clean = (value?: string | null) => (value ?? "").replace(/\s+/g, " ").trim();

export function html(body: string): Document {
  return new DOMParser().parseFromString(body.trimStart(), "text/html");
}

export function plain(markup?: string | null): string {
  if (!markup) return "";
  const doc = html(markup.replace(/<\/(?:p|div|li|h[1-6])>/gi, "$& ").replace(/<br\s*\/?>/gi, " "));
  doc.querySelectorAll("script, style, template, noscript").forEach((node) => node.remove());
  return clean(doc.body.textContent);
}

export function normalizeDate(value?: string | null): string | undefined {
  if (!value) return;
  const text = clean(value);
  const numeric = /^(20\d{2})[年./-]?(\d{1,2})[月./-]?(\d{1,2})(?:日|\b)/.exec(text);
  if (numeric && !/T\d/.test(text)) {
    const [, year, month, day] = numeric;
    const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) return date;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export function dateLabel(date?: string): string {
  if (!date) return "日期未公布";
  if (date.length <= 10) return date;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date(date));
}

export function deadlineTime(date: string): number {
  return Date.parse(date.length === 10 ? `${date}T23:59:59.999+08:00` : date);
}

export function activeStories(stories: NewsStory[], now: number): NewsStory[] {
  const seen = new Set<string>();
  return stories.filter((story) => {
    const deadline = story.offer?.deadline;
    if (deadline && deadlineTime(deadline) < now) return false;
    const key = story.offer ? `${story.source}:${story.title.toLowerCase()}` : story.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function orderStories(category: Category, stories: NewsStory[]): NewsStory[] {
  return [...stories].sort((a, b) => {
    if (category === "open") return (a.github?.rank ?? 0) - (b.github?.rank ?? 0);
    if (category === "model") {
      const cutoff = (story: NewsStory) => story.offer?.kind === "free" && story.offer.deadline
        ? deadlineTime(story.offer.deadline) : Number.MAX_SAFE_INTEGER;
      const deadlineDifference = cutoff(a) - cutoff(b);
      if (deadlineDifference) return deadlineDifference;
    }
    return (b.date ?? "").localeCompare(a.date ?? "");
  });
}

export function measureExpired(published: string, now: Date): boolean {
  const date = new Date(published);
  if (!Number.isFinite(date.getTime())) return true;
  const monthAfterExpiry = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 3, 0));
  const expiry = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2,
    Math.min(date.getUTCDate(), monthAfterExpiry.getUTCDate()), 23, 59, 59, 999);
  return now.getTime() > expiry;
}

export function batch<T>(values: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
    values.slice(index * size, (index + 1) * size));
}

export function localized(value: string): boolean {
  return /[a-z]{3,}/i.test(value) && !/[\u3400-\u9fff]/.test(value);
}

export async function processNewsText(engine: OnlineEngine, operation: "translate" | "summary", texts: string[]) {
  if (!isTauri() || !engine.scope || !engine.apiUrl.trim() || !engine.modelId.trim()) {
    throw new Error("AI 引擎未连接");
  }
  return invoke<string[]>("process_news_text", { config: engine, operation, texts });
}

export function articleText(body: string): string {
  const doc = html(body);
  const root = doc.querySelector("article, #UCAP-CONTENT, #UCAP-CONTENT-BOX, .TRS_Editor, main, [role=main]");
  if (!root) return "";
  root.querySelectorAll("nav, aside, script, style, template, noscript, footer, button").forEach((node) => node.remove());
  return [...root.querySelectorAll("p")].map((node) => clean(node.textContent)).filter(Boolean).join("\n");
}
