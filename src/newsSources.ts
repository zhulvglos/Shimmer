import {
  batch, clean, html, httpsUrl, normalizeDate, plain, readLocal, readSource, saveLocal,
  type Feed, type FeedContent, type Measure, type NewsStory, type SourceResponse,
} from "./newsData";
import { MODEL_FEEDS } from "./newsModelSources";

const CHINA_MONEY = "https://www.chinamoney.com.cn";
const NBS = "https://www.stats.gov.cn/sj/zxfb/";
const PBC = "https://www.pbc.gov.cn/goutongjiaoliu/113456/113469/index.html";
const FED = "https://www.federalreserve.gov/feeds/press_monetary.xml";
const POLICY_LIBRARY = "https://sousuo.www.gov.cn/search-gov/data?t=zhengcelibrary&q=&p=1&n=15&sort=pubtime&sortType=1&searchfield=title%3Acontent%3Asummary";
const TREASURY = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query";
const GITHUB = "https://github.com/trending?since=daily";
const AIHOT = "AIHOT 精选";

function available(value: unknown): asserts value {
  if (!value) throw new Error("来源暂不可用");
}

function child(element: Element, ...names: string[]): Element | undefined {
  return [...element.children].find((item) => names.includes(item.localName));
}

function aihotOriginalUrl(address: string | null | undefined, base: string) {
  const url = httpsUrl(address, base);
  return url && !/^(?:[\w-]+\.)*aihot\.news$/i.test(new URL(url).hostname) ? url : undefined;
}

export function aihotApiStories(response: SourceResponse): NewsStory[] {
  interface Item {
    title?: string;
    summary?: string;
    publishedAt?: string;
    source?: { name?: string };
    links?: { aihot?: string; original?: string };
  }
  const payload = JSON.parse(response.body) as { items?: Item[] };
  available(Array.isArray(payload.items));
  return payload.items.slice(0, 25).flatMap((item) => {
    const url = httpsUrl(item.links?.aihot, response.url);
    const title = plain(item.title);
    if (!url || !title || !/^https:\/\/(?:www\.)?aihot\.news\/items\//i.test(url)) return [];
    return [{ id: url, url, title, source: AIHOT, date: normalizeDate(item.publishedAt),
      lead: plain(item.summary).slice(0, 1800) || undefined,
      attribution: clean(item.source?.name) || undefined,
      originalUrl: aihotOriginalUrl(item.links?.original, response.url) }];
  });
}

export function feedStories(response: SourceResponse, source: string): NewsStory[] {
  const body = response.body.trim();
  if (body.startsWith("{")) {
    const feed = JSON.parse(body) as { version?: string; items?: Record<string, string>[] };
    available(feed.version?.startsWith("https://jsonfeed.org/version/") && Array.isArray(feed.items));
    return (feed.items ?? []).slice(0, 25).flatMap((item) => {
      const url = httpsUrl(item.url || item.external_url, response.url);
      const title = plain(item.title);
      if (!url || !title) return [];
      return [{ id: url, url, title, source, date: normalizeDate(item.date_published),
        lead: plain(item.summary || item.content_text || item.content_html).slice(0, 1800) || undefined }];
    });
  }
  const document = new DOMParser().parseFromString(body, "application/xml");
  const root = document.documentElement;
  available(root && ["rss", "feed", "RDF"].includes(root.localName) && !document.querySelector("parsererror"));
  return [...document.getElementsByTagName("*")].filter((element) => ["item", "entry"].includes(element.localName))
    .slice(0, 25).flatMap((item) => {
      const link = [...item.children].find((element) => element.localName === "link"
        && !["self", "enclosure"].includes(element.getAttribute("rel") ?? ""));
      const url = httpsUrl(link?.getAttribute("href") ?? link?.textContent, response.url);
      const title = plain(child(item, "title")?.textContent);
      if (!url || !title) return [];
      const description = child(item, "description", "summary")?.textContent;
      let lead = plain(description);
      let originalUrl: string | undefined;
      let attribution: string | undefined;
      if (source === AIHOT) {
        const content = html(description ?? "");
        const original = [...content.querySelectorAll("a[href]")].find((anchor) => clean(anchor.textContent) === "阅读原文");
        originalUrl = aihotOriginalUrl(original?.getAttribute("href"), url);
        for (const paragraph of content.querySelectorAll("p")) {
          if ((original && paragraph.contains(original)) || /^via AIHOT\b/i.test(clean(paragraph.textContent))) paragraph.remove();
        }
        lead = clean(content.body.textContent);
        const author = clean(child(item, "author", "creator")?.textContent);
        attribution = (author.match(/^[^\s@]+@[^\s]+\s+\((.+)\)$/)?.[1] ?? (author.includes("@") ? "" : author)) || undefined;
      }
      return [{
        id: url, url, title, source,
        date: normalizeDate(child(item, "pubDate", "published", "updated", "date")?.textContent),
        lead: lead && lead !== title ? lead.slice(0, 1800) : undefined,
        originalUrl, attribution,
      }];
    });
}

export function aihotPageStories(response: SourceResponse): NewsStory[] {
  const doc = html(response.body);
  const curated = doc.querySelector('link[rel="alternate"][type="application/rss+xml"][title*="精选"]');
  available(curated && new URL(response.url).pathname === "/");
  const stories = [...doc.querySelectorAll("article[data-item-id]")].flatMap((article) => {
    const link = article.querySelector('h3 a[href^="/items/"]');
    const url = httpsUrl(link?.getAttribute("href"), response.url);
    const title = clean(link?.textContent);
    const date = normalizeDate(article.querySelector("time[datetime]")?.getAttribute("datetime"));
    if (!url || !title || !date) return [];
    const lead = clean(article.querySelector("p")?.textContent);
    return [{ id: url, url, title, date, source: AIHOT, lead: lead || undefined }];
  });
  available(stories.length);
  return stories;
}

async function aihot(): Promise<FeedContent> {
  try {
    return { stories: feedStories(await readSource("", "aihot"), AIHOT) };
  } catch {
    // Continue with AIHOT's public selected-items endpoint.
  }
  try {
    return { stories: aihotApiStories(await readSource("https://aihot.news/api/v1/items?mode=selected&limit=25")) };
  } catch {
    // The curated HTML page can still supply titles and summaries.
  }
  return { stories: aihotPageStories(await readSource("https://aihot.news/")) };
}

function pageLinks(response: SourceResponse, selector: string, source: string): NewsStory[] {
  const seen = new Set<string>();
  return [...html(response.body).querySelectorAll(selector)].flatMap((link) => {
    const url = httpsUrl(link.getAttribute("href"), response.url);
    const title = clean(link.getAttribute("title") || link.textContent);
    if (!url || !title || seen.has(url)) return [];
    seen.add(url);
    const nearby = clean(link.parentElement?.parentElement?.textContent);
    const date = normalizeDate(new URL(url).pathname.match(/(?:t|\/)(20\d{6})/)?.[1]
      ?? nearby.match(/20\d{2}[-./年]\d{1,2}[-./月]\d{1,2}/)?.[0]);
    return [{ id: url, title, url, source, date }];
  });
}

async function policy(): Promise<FeedContent> {
  const response = await readSource(POLICY_LIBRARY);
  interface Policy { title: string; url: string; pubtimeStr?: string; summary?: string }
  const data = JSON.parse(response.body) as {
    code?: number | string;
    searchVO?: { catMap?: Record<string, { listVO?: Policy[] }> };
  };
  const categories = data.searchVO?.catMap;
  available(String(data.code) === "200" && categories);
  const items = [...(categories.gongwen?.listVO ?? []), ...(categories.bumenfile?.listVO ?? [])];
  return { stories: items.flatMap((item) => {
    const url = httpsUrl(item.url);
    const title = plain(item.title);
    if (!url || !title || new URL(url).hostname !== "www.gov.cn" || !new URL(url).pathname.startsWith("/zhengce/zhengceku/")) return [];
    return [{ id: url, title, url, source: "中国政府网", date: normalizeDate(item.pubtimeStr),
      lead: plain(item.summary).slice(0, 1200) || undefined }];
  }).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 20) };

}

async function githubDownloads(repo: string): Promise<number | undefined> {
  const key = `shimmer.news.release.${repo}`;
  const cached = readLocal<{ time: number; downloads?: number } | null>(key, null);
  if (cached && Date.now() - cached.time < 12 * 60 * 60 * 1000) return cached.downloads;
  try {
    const response = await readSource(`https://api.github.com/repos/${repo}/releases?per_page=30`);
    const releases = JSON.parse(response.body) as Array<{ assets: { download_count: number }[] }>;
    const assets = releases.flatMap((item) => item.assets);
    const downloads = assets.length ? assets.reduce((sum, asset) => sum + asset.download_count, 0) : undefined;
    saveLocal(key, { time: Date.now(), downloads });
    return downloads;
  } catch {
    return cached?.downloads;
  }
}

export function githubStories(response: SourceResponse): NewsStory[] {
  const number = (value?: string) => Number(value?.replaceAll(",", ""));
  const cards = [...html(response.body).querySelectorAll("article.Box-row")];
  const stories: NewsStory[] = [];
  for (const card of cards) {
    const url = httpsUrl(card.querySelector("h2 a")?.getAttribute("href"), response.url);
    const project = url && /^\/([\w.-]+\/[\w.-]+)\/?$/.exec(new URL(url).pathname)?.[1];
    const today = number(card.textContent?.match(/([\d,]+)\s+stars? today/i)?.[1]);
    const stars = number(clean(card.querySelector('a[href$="/stargazers"]')?.textContent) || undefined);
    if (!url || !project || !Number.isFinite(today) || !Number.isFinite(stars)) continue;
    stories.push({
      id: url, url, title: project, source: "GitHub", date: new Date().toISOString(),
      lead: clean(card.querySelector("p")?.textContent) || undefined,
      github: { rank: 0, today, stars,
        language: clean(card.querySelector('[itemprop="programmingLanguage"]')?.textContent) || undefined },
    });
  }
  available(stories.length || html(response.body).querySelector(".blankslate"));
  return stories.sort((a, b) => (b.github?.today ?? 0) - (a.github?.today ?? 0)).slice(0, 10)
    .map((story, index) => story.github ? { ...story, github: { ...story.github, rank: index + 1 } } : story);
}

async function github(): Promise<FeedContent> {
  const stories = githubStories(await readSource(GITHUB));
  for (const group of batch(stories, 5)) {
    await Promise.all(group.map(async (story) => {
      if (story.github) story.github.downloads = await githubDownloads(story.title);
    }));
  }
  return { stories };
}

function compare(next?: number, last?: number): Measure["direction"] {
  if (next === undefined || last === undefined) return;
  return next > last ? "↑" : next < last ? "↓" : "→";
}

function signedPercent(verb: string, value: string): number {
  return Number(value) * (verb === "下降" ? -1 : 1);
}

function previousPeriod(period: string): string {
  const [year, month] = period.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return date.toISOString().slice(0, 7);
}

function dataPeriod(month: string, published: string): string {
  const year = Number(published.slice(0, 4)) - (Number(month) > Number(published.slice(5, 7)) ? 1 : 0);
  return `${year}-${month.padStart(2, "0")}`;
}

function adjacentMetric(reports: Measure[], latest: Measure): Measure | undefined {
  return reports.find((item) => item.id === latest.id && item.period === previousPeriod(latest.period));
}

async function nationalStatistics(): Promise<FeedContent> {
  const index = await readSource(NBS);
  const links = pageLinks(index, 'a[href*="/t20"]', "国家统计局");
  const prior = await readSource(new URL("index_1.html", NBS).href).catch(() => undefined);
  if (prior) links.push(...pageLinks(prior, 'a[href*="/t20"]', "国家统计局")
    .filter((item) => !links.some((link) => link.url === item.url)));
  const cpi = links.flatMap((link) => {
    const match = /月份居民消费价格(?:同比)?(?:(上涨|下降)([\d.]+)%|持平)/.exec(link.title);
    const month = /(?:年|^)(\d{1,2})月份/.exec(link.title)?.[1];
    if (!match || !month || !link.date) return [];
    const value = match[1] ? signedPercent(match[1], match[2]) : 0;
    return [{ id: "cpi" as const, name: "CPI 同比", value: `${value}%`,
      period: dataPeriod(month, link.date), published: link.date, url: link.url }];
  });
  const byPeriod = (a: Measure, b: Measure) => b.period.localeCompare(a.period);
  cpi.sort(byPeriod);
  const cpiLatest: Measure[] = cpi.slice(0, 1);
  for (const latest of cpiLatest) {
    const earlier = adjacentMetric(cpi, latest);
    if (earlier) {
      latest.change = parseFloat(latest.value) - parseFloat(earlier.value);
      latest.direction = compare(latest.change, 0);
    }
  }

  const reports = links.filter((item) => /(?:\d{1,2}月份|一季度|上半年|前三季度|全年)国民经济运行/.test(item.title) && item.date).slice(0, 4);
  const pages = await Promise.allSettled(reports.map(async (report): Promise<Measure[]> => {
    const published = report.date ?? "";
    const month = /(?:年|^)(\d{1,2})月份/.exec(report.title)?.[1]
      ?? Object.entries({ 一季度: "3", 上半年: "6", 前三季度: "9", 全年: "12" })
        .find(([label]) => report.title.includes(`${label}国民经济运行`))?.[1];
    if (!month) return [];
    const period = dataPeriod(month, published);
    const text = plain((await readSource(report.url)).body).replace(/\s+/g, "");
    const employment = new RegExp(`(?:^|[^\\d—–-])${month}月份，全国城镇调查失业率为([\\d.]+)%([^。]*)`).exec(text);
    const retail = new RegExp(`(?:^|[^\\d—–-])${month}月份，社会消费品零售总额([\\d,]+)亿元，同比(?:名义)?(增长|下降)([\\d.]+)%([^。]*)`).exec(text);
    const result: Measure[] = [];
    if (employment) {
      const trend = /比上月(上升|下降)([\d.]+)个百分点|与上月持平/.exec(employment[2]);
      result.push({ id: "employment", name: "城镇调查失业率", value: `${employment[1]}%`, period, published, url: report.url,
        direction: trend ? trend[1] === "上升" ? "↑" : trend[1] === "下降" ? "↓" : "→" : undefined,
        change: trend ? trend[1] ? signedPercent(trend[1], trend[2]) : 0 : undefined });
    }
    if (retail) {
      result.push({ id: "retail", name: "社会消费品零售总额", value: `${retail[1]} 亿元 · 同比 ${signedPercent(retail[2], retail[3])}%`,
        displayValue: `${signedPercent(retail[2], retail[3])}%`, period, published, url: report.url });
    }
    return result;
  }));
  const history = pages.flatMap((page) => page.status === "fulfilled" ? page.value : []).sort(byPeriod);
  const measures = [...cpiLatest];
  for (const id of ["employment", "retail"] as const) {
    const latest = history.find((item) => item.id === id);
    if (!latest) continue;
    const earlier = adjacentMetric(history, latest);
    if (earlier && !latest.direction) {
      const comparable = (measure: Measure) => parseFloat(measure.value.split("同比 ").at(-1) ?? "");
      latest.change = comparable(latest) - comparable(earlier);
      latest.direction = compare(latest.change, 0);
    }
    measures.push(latest);
  }
  available(measures.length);
  return { measures, partial: measures.length < 3 || pages[0]?.status === "rejected" };
}

async function treasury(): Promise<FeedContent> {
  const response = await readSource(`${TREASURY}?sort=-auction_date&page%5Bsize%5D=20`);
  const { data } = JSON.parse(response.body) as { data?: Array<Record<string, string>> };
  available(Array.isArray(data));
  const securityType: Record<string, string> = { Bill: "短期国库券", Note: "中期国债", Bond: "长期国债", TIPS: "通胀保值国债", FRN: "浮息国债" };
  const stories = (data ?? []).flatMap((item) => {
    if (!item.cusip || !item.auction_date) return [];
    const title = `${item.security_term.replace(/\s*-?\s*Year/i, " 年").replace(/\s*-?\s*Week/i, " 周").replace(/\s*-?\s*Month/i, " 个月")}美国${securityType[item.security_type] ?? item.security_type}拍卖`;
    const url = `${TREASURY}?filter=cusip:eq:${encodeURIComponent(item.cusip)},auction_date:eq:${item.auction_date}`;
    const facts = [
      `拍卖日期 ${item.auction_date}`, `CUSIP ${item.cusip}`,
      item.int_rate && item.int_rate !== "null" ? `票面利率 ${item.int_rate}%` : "",
    ];
    return [{ id: url, url, title, date: item.auction_date, source: "美国财政部", lead: facts.filter(Boolean).join(" · ") }];
  });
  return { stories, partial: !!data?.length && !stories.length };
}

function percent(value: string): number {
  const words: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  const [whole, numerator, denominator] = value.trim().split(/[\s/–-]/).filter(Boolean);
  const number = words[whole.toLowerCase()] ?? Number(whole);
  return denominator ? number + Number(numerator) / Number(denominator) : number;
}

export function fedRate(body: string): string | undefined {
  const text = plain(body).replace(/[¼½¾]/g, (part) => ({ "¼": "-1/4", "½": "-1/2", "¾": "-3/4" })[part] ?? part);
  const match = /target range for the federal funds rate[^。]{0,115}?\b(?:to|at|of)\s+(\d+(?:\.\d+)?(?:\s*[- ]\s*\d\/\d)?|zero|one|two|three|four|five|six|seven)\s+(?:to|and|through)\s+(\d+(?:\.\d+)?(?:\s*[- ]\s*\d\/\d)?|zero|one|two|three|four|five|six|seven)\s*percent/i.exec(text);
  if (!match) return;
  const [lower, upper] = [percent(match[1]), percent(match[2])];
  if (Number.isFinite(lower) && Number.isFinite(upper) && lower <= upper) return `${lower}%–${upper}%`;
}

async function fed(): Promise<FeedContent> {
  const stories = feedStories(await readSource(FED), "美联储");
  const statement = stories.find((story) => /issues FOMC statement/i.test(story.title));
  const rate = statement ? await readSource(statement.url).then((page) => fedRate(page.body)).catch(() => undefined) : undefined;
  const measures: Measure[] = rate && statement?.date ? [{
    id: "fed", name: "美国联邦基金目标利率", value: rate, period: statement.date.slice(0, 7),
    published: statement.date.slice(0, 10), url: statement.url,
  }] : [];
  return { stories, measures, partial: !measures.length };
}

async function pbc(): Promise<FeedContent> {
  const stories = pageLinks(await readSource(PBC), '.newslist_style a[href*="/113469/20"]', "中国人民银行");
  available(stories.length);
  return { stories: stories.slice(0, 15) };
}

async function lpr(): Promise<FeedContent> {
  const response = await readSource(`${CHINA_MONEY}/ags/ms/cm-u-bk-currency/LprHis`);
  const data = JSON.parse(response.body) as { records?: Array<Record<string, string>> };
  const latest = data.records?.[0];
  available(latest);
  const published = normalizeDate(latest.showDateCN)?.slice(0, 10);
  const one = latest["1Y"];
  const five = latest["5Y"];
  available(published && /^\d+(?:\.\d+)?%?$/.test(one) && /^\d+(?:\.\d+)?%?$/.test(five));
  const prior = data.records?.[1];
  const priorDate = normalizeDate(prior?.showDateCN)?.slice(0, 7);
  return { measures: ([
    { id: "lpr1", name: "中国 LPR 1 年期", value: one, tenor: "1Y" },
    { id: "lpr5", name: "中国 LPR 5 年期以上", value: five, tenor: "5Y" },
  ] as const).map(({ tenor, value, ...metric }) => {
    const previous = prior?.[tenor];
    const change = previous && /^\d+(?:\.\d+)?%?$/.test(previous) && priorDate === previousPeriod(published.slice(0, 7))
      ? parseFloat(value) - parseFloat(previous) : undefined;
    return { ...metric, value: `${value.replace(/%$/, "")}%`, change, direction: compare(change, 0),
      period: published.slice(0, 7), published, url: `${CHINA_MONEY}/chinese/bklpr/` };
  }) };
}

async function bbc(): Promise<FeedContent> {
  const response = await readSource("", "bbc");
  if (response.rssOnly) {
    const age = Date.now() - Date.parse(response.lastModified ?? "");
    available(age >= 0 && age <= 24 * 60 * 60 * 1000);
  }
  const { Converter } = await import("opencc-js/t2cn");
  const convert = Converter({ from: "twp", to: "cn" });
  return { stories: feedStories(response, "BBC 中文").map((story) => ({
    ...story, rssOnly: response.rssOnly,
    title: convert(story.title), lead: story.lead ? convert(story.lead) : undefined,
  })) };
}

export const NEWS_FEEDS: Feed[] = [
  { id: "aihot", category: "ai", read: aihot },
  ...MODEL_FEEDS,
  { id: "github", category: "open", read: github },
  { id: "policy", category: "economy", read: policy },
  { id: "statistics", category: "economy", read: nationalStatistics },
  { id: "fed", category: "finance", read: fed },
  { id: "treasury", category: "finance", read: treasury },
  { id: "pbc", category: "finance", read: pbc },
  { id: "lpr", category: "finance", read: lpr },
  { id: "bbc", category: "politics", read: bbc },
  { id: "dezeen", category: "design", read: async () => ({ stories: feedStories(await readSource("https://www.dezeen.com/feed/"), "Dezeen") }) },
];
