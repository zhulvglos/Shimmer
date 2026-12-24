import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Chevron, type OnlineEngine } from "./App";
import {
  NEWS_CATEGORIES, activeStories, articleText, batch, dateLabel, deadlineTime, localized, measureExpired,
  orderStories, processNewsText, readLocal, readSource, saveLocal, httpsUrl, type Category, type Measure, type NewsStory,
} from "./newsData";
import { NEWS_FEEDS } from "./newsSources";
import { readNewsText, refreshNews, saveNewsText, useNewsFeedStore } from "./newsFeedStore";
import { savedCategories, saveCategories } from "./personal";

const PLATFORMS = ["小红书", "微博", "X", "Reddit", "Threads"];
const PLATFORM_KEY = "shimmer.news.platforms";
const MEASURE_ORDER = ["cpi", "employment", "retail", "lpr1", "lpr5", "fed"];
const translationRequests = new Map<string, number>();
const titleKey = (title: string) => `title:${title}`;
const descriptionKey = (description: string) => `description:${description}`;
const number = new Intl.NumberFormat("zh-CN");

function RefreshIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" /></svg>;
}

function SourceLink({ url, children }: { url: string; children: string }) {
  const [failed, setFailed] = useState(false);
  if (!httpsUrl(url)) return <small>暂无有效链接</small>;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isTauri()) return;
    event.preventDefault();
    setFailed(false);
    void invoke("open_external_url", { url }).catch(() => setFailed(true));
  };
  return <><a href={url} target="_blank" rel="noopener noreferrer" onClick={open}>{children}</a>
    {failed && <small role="alert">无法打开默认浏览器，请重试。</small>}
  </>;
}

export function SocialNews() {
  const [platforms, setPlatforms] = useState<string[]>(() => {
    const stored = readLocal<string[]>(PLATFORM_KEY, []);
    return PLATFORMS.filter((platform) => stored.includes(platform));
  });
  function toggle(platform: string) {
    const next = platforms.includes(platform) ? platforms.filter((item) => item !== platform) : [...platforms, platform];
    setPlatforms(next);
    saveLocal(PLATFORM_KEY, next);
  }
  return <section className="news-page news-feed">
    <div className="count-bar"><span>社交平台榜</span></div>
    <div className="pillrow news-platforms" role="group" aria-label="社交平台">
      {PLATFORMS.map((platform) => <button key={platform} type="button" className="pill"
        aria-pressed={platforms.includes(platform)} onClick={() => toggle(platform)}>{platform}</button>)}
    </div>
    <div className="news-status">验证中</div>
    {platforms.map((platform) => <article key={platform} className="news-story" aria-label={`${platform} · 验证中`}>
      <div className="news-story-head"><span><small>{platform}</small><strong aria-hidden="true">—</strong></span></div>
    </article>)}
  </section>;
}

function storyTitle(story: NewsStory) {
  if (story.github) return story.title;
  return readNewsText(titleKey(story.title)) ?? story.title;
}

function storyMeta(story: NewsStory, now: number) {
  if (story.github) {
    const date = story.date ? dateLabel(story.date) : "";
    const period = date === dateLabel(new Date(now).toISOString()) ? "今日" : date || "榜单缓存";
    return `第 ${story.github.rank} 名 · ${period} +${number.format(story.github.today)} 星标`;
  }
  if (!story.offer) return [story.source, story.date && dateLabel(story.date)].filter(Boolean).join(" · ");
  const offer = story.offer;
  const ending = offer.deadline && deadlineTime(offer.deadline) - now <= 3 * 86400000;
  return [story.source, offer.kind === "free" ? "限时免费" : "新模型",
    ending && "即将到期", !offer.verified && "未核实", story.date && dateLabel(story.date)].filter(Boolean).join(" · ");
}

function measureTitle(category: Category) {
  return category === "economy" ? "国家统计局月度数据" : "中美政策利率";
}

const MEASURE_LABELS: Record<Measure["id"], string> = {
  cpi: "CPI 涨幅", employment: "城镇失业率", retail: "社会零售",
  lpr1: "LPR 1 年期", lpr5: "LPR 5 年期", fed: "联邦基金利率",
};

function shortDate(value: string) {
  const [, month, day] = dateLabel(value).split("-");
  return `${Number(month)}月${Number(day)}日`;
}

function measureValue(item: Measure) {
  const value = item.displayValue ?? item.value.split("同比 ").at(-1) ?? item.value;
  return (item.id === "cpi" || item.id === "retail") && parseFloat(value) > 0 ? `+${value}` : value;
}

function measureComparison(item: Measure) {
  if (!item.direction) return `${shortDate(item.published)}发布`;
  if (item.direction === "→") return "→ 与上月持平";
  const change = item.change === undefined ? "" : ` ${number.format(Math.abs(item.change))}`;
  return item.direction === "↑" ? `↑ 比上月高${change}` : `↓ 比上月低${change}`;
}

function MeasuresCard({ category, measures, stale, now }: {
  category: Category; measures: Measure[]; stale: boolean; now: number;
}) {
  const old = measures.some((item) => measureExpired(item.published, new Date(now)));
  const values = [...measures].sort((a, b) => MEASURE_ORDER.indexOf(a.id) - MEASURE_ORDER.indexOf(b.id));
  const latest = values.reduce((last, item) => item.published > last.published ? item : last);
  const mixedPeriods = values.some((item) => item.period !== latest.period);
  const sources = [...new Map(values.map((item) => [item.url, item])).values()];
  const month = Number(latest.period.split("-")[1]);
  const changes = values.flatMap((item) => {
    if (!item.direction) return [];
    const names = { cpi: "物价同比涨幅", retail: "消费同比增速", employment: "城镇失业率" } as const;
    if (!(item.id === "cpi" || item.id === "retail" || item.id === "employment")) return [];
    const movement = item.direction === "↑" ? "上升" : item.direction === "↓" ? "下降" : "持平";
    return [`${names[item.id]}较上月${movement}`];
  });
  const summary = category === "economy" ? changes.join("，") : "";
  return <article className={`news-measures${old ? " news-measures--old" : ""}`} aria-label={measureTitle(category)}>
    <header className="news-measures-caption">
      {category === "economy" ? "本月数据" : "政策利率"} · {month}月（{shortDate(latest.published)}发布）
      {old && " · 数据可能过期"}{stale && " · 部分数据未更新"}
    </header>
    <dl className="news-measures-grid">
      {values.map((item) => <div className="news-measures-row" key={item.id}>
        <dt>{MEASURE_LABELS[item.id]}</dt>
        <dd className="news-measures-value" title={item.value}>{measureValue(item)}</dd>
        <dd className="news-measures-comparison">{measureComparison(item)}</dd>
      </div>)}
    </dl>
    <footer className="news-measures-footer">
      {summary && <p>{summary}。</p>}
      <div className="news-measures-sources">
        来源 · {category === "economy" && mixedPeriods && "国家统计局 "}
        {sources.map((item, index) => {
          const source = category === "economy" ? "国家统计局" : item.id === "fed" ? "美联储" : "中国货币网";
          const date = `${Number(item.period.split("-")[1])}月（${shortDate(item.published)}发布）`;
          return <span key={item.url}>
            {index > 0 && "、"}
            <SourceLink url={item.url}>{mixedPeriods ? (category === "economy" ? date : `${source} ${date}`) : source}</SourceLink>
          </span>;
        })}
      </div>
    </footer>
  </article>;
}

function StoryCard({ story, now, engine, category }: {
  story: NewsStory; now: number; engine: OnlineEngine; category: Category;
}) {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState<string>();
  const summaryKey = `summary:${story.url}:${story.date ?? ""}`;
  const summary = readNewsText(summaryKey);
  const title = storyTitle(story);
  const lead = story.lead ? readNewsText(descriptionKey(story.lead)) ?? story.lead : undefined;
  const canSummarize = !story.lead && !story.github && !story.offer && !story.rssOnly;
  async function toggle() {
    setOpen(!open);
    if (open || !canSummarize || summary || attempt === "正在生成" || attempt === "no-summary") return;
    if (!engine.scope || !engine.apiUrl.trim() || !engine.modelId.trim()) return;
    setAttempt("正在生成");
    try {
      const article = articleText((await readSource(story.url, category === "politics" ? "bbc" : undefined)).body);
      if (article.length < (/[\u3400-\u9fff]/.test(article) ? 450 : 1100)) {
        setAttempt("no-summary");
        return;
      }
      const [value] = await processNewsText(engine, "summary", [article.slice(0, 7000)]);
      saveNewsText({ [summaryKey]: value });
      setAttempt(undefined);
    } catch {
      setAttempt("摘要暂不可用");
    }
  }
  const offer = story.offer;
  const github = story.github;
  return <article className={`news-story${open ? " open" : ""}`}>
    <button type="button" className="news-story-head" aria-expanded={open} onClick={() => void toggle()}>
      <span><small>{storyMeta(story, now)}</small><strong>{title}</strong></span>
      <Chevron dir={open ? "down" : "right"} />
    </button>
    {open && <div className="news-story-detail">
      {github && <small>
        {github.language && `${github.language} · `}总星标 {number.format(github.stars)}
        {github.downloads !== undefined && ` · 发布包下载 ${number.format(github.downloads)}`}
      </small>}
      {offer?.kind === "free" && <>
        <p>免费额度 · {offer.allowance ?? "官方未公布"}</p>
        <p>截止日期 · {offer.deadline ? dateLabel(offer.deadline) : "官方未公布"}</p>
        <p>领取条件 · {offer.conditions ?? "官方未公布"}</p>
        <p>到期是否转付费 · {offer.convertsToPaid ?? "官方未公布"}</p>
      </>}
      {lead && <p>{lead}</p>}
      {summary && <><small>AI 摘要</small><p>{summary}</p></>}
      {!summary && attempt && attempt !== "no-summary" && <small role="status">{attempt}</small>}
      {category === "ai" ? <div className="news-story-links">
        {story.attribution && <small>{story.attribution}</small>}
        <SourceLink url={story.url}>站内阅读</SourceLink>
        {story.originalUrl && <SourceLink url={story.originalUrl}>阅读原文</SourceLink>}
      </div> : <SourceLink url={story.url}>查看原文</SourceLink>}
    </div>}
  </article>;
}

function requestTranslations(stories: NewsStory[], engine: OnlineEngine) {
  if (!engine.scope || !engine.apiUrl.trim() || !engine.modelId.trim()) return;
  const entries = new Map<string, string>();
  for (const story of stories) {
    if (!story.github && localized(story.title)) entries.set(titleKey(story.title), story.title);
    if (story.github && story.lead && localized(story.lead)) entries.set(descriptionKey(story.lead), story.lead);
  }
  const now = Date.now();
  const toTranslate = [...entries].filter(([key]) => !readNewsText(key)
    && now - (translationRequests.get(key) ?? 0) > 60_000);
  if (!toTranslate.length) return;
  toTranslate.forEach(([key]) => translationRequests.set(key, now));
  void (async () => {
    for (const group of batch(toTranslate, 15)) {
      try {
        const results = await processNewsText(engine, "translate", group.map(([, value]) => value));
        saveNewsText(Object.fromEntries(group.map(([key], index) => [key, results[index]])));
      } catch {
        break;
      }
    }
  })();
}

function categoryData(category: Category, snapshot: ReturnType<typeof useNewsFeedStore>, now: number) {
  const sources = NEWS_FEEDS.filter((feed) => feed.category === category);
  const entries = sources.flatMap((feed) => snapshot.feeds[feed.id] ? [snapshot.feeds[feed.id]] : []);
  const stories = activeStories(orderStories(category, entries.flatMap((entry) => entry.content?.stories ?? [])), now);
  const measures = entries.flatMap((entry) => entry.content?.measures ?? []);
  const pending = sources.some((feed) => snapshot.pending.has(feed.id));
  const hasSource = entries.some((entry) => entry.content && !entry.failed);
  const failed = sources.some((feed) => snapshot.feeds[feed.id]?.failed || snapshot.feeds[feed.id]?.content?.partial);
  const status = pending || !entries.length ? "" : !hasSource && failed ? "来源暂不可用" : "暂无新内容";
  const measurementsStale = sources.some((feed) => ["statistics", "fed", "lpr"].includes(feed.id)
    && (snapshot.feeds[feed.id]?.failed || snapshot.feeds[feed.id]?.content?.partial));
  return { stories, measures, status, measurementsStale };
}

export function InterestNews({ domain, onDomain, engine }: {
  domain: string | null; onDomain: (id: string | null) => void; engine: OnlineEngine;
}) {
  const snapshot = useNewsFeedStore();
  const [now, setNow] = useState(Date.now);
  const [picked, setPicked] = useState(() => savedCategories(NEWS_CATEGORIES.map((item) => item.id)));
  const [pickerOpen, setPickerOpen] = useState(false);
  const toggleCategory = (id: string) => {
    const next = picked.includes(id)
      ? (picked.length > 1 ? picked.filter((value) => value !== id) : picked)
      : NEWS_CATEGORIES.map((item) => item.id).filter((value) => value === id || picked.includes(value));
    setPicked(next); saveCategories(next);
  };
  const active = NEWS_CATEGORIES.find((item) => item.id === domain);
  const all = useMemo(() => NEWS_CATEGORIES.filter((item) => picked.includes(item.id))
    .map((item) => ({ ...item, ...categoryData(item.id, snapshot, now) })), [snapshot, now, picked]);
  const current = all.find((item) => item.id === active?.id);
  const translating = current?.stories ?? all.flatMap((item) => item.stories.slice(0, 1));
  const engineRef = useMemo(() => ({
    apiUrl: engine.apiUrl, modelId: engine.modelId, credential: engine.credential, scope: engine.scope,
  }), [engine.apiUrl, engine.credential, engine.modelId, engine.scope]);

  useEffect(() => {
    refreshNews();
    const timer = window.setInterval(() => { setNow(Date.now()); refreshNews(); }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { requestTranslations(translating, engineRef); }, [translating, engineRef]);

  const busy = snapshot.pending.size > 0;
  return <section className="news-page news-feed">
    <div className="count-bar">
      <span>{current ? `${current.name} · ${current.stories.length} 条` : `兴趣 · ${all.length} 类`}</span>
      {current ? <button type="button" className="count-export news-back-action" aria-label="返回兴趣总览" onClick={() => onDomain(null)}>
        <Chevron dir="left" />
      </button> : <div className="news-interest-actions">
        <button type="button" className="news-domain-action" aria-label="选择领域" aria-expanded={pickerOpen}
          aria-controls="news-domain-picker" onClick={() => setPickerOpen((open) => !open)}>
          领域<Chevron dir={pickerOpen ? "up" : "down"} />
        </button>
        <button type="button" className="count-export" aria-label="刷新兴趣资讯" disabled={busy}
          onClick={() => { setNow(Date.now()); void refreshNews(true); }}><RefreshIcon /></button>
      </div>}
    </div>
    {!current && <div id="news-domain-picker" className="news-domain-picker" hidden={!pickerOpen}
      role="group" aria-label="选择关心的领域">
      {NEWS_CATEGORIES.map((item) => {
        const selected = picked.includes(item.id);
        return <button type="button" key={item.id} aria-pressed={selected}
          disabled={picked.length === 1 && selected} onClick={() => toggleCategory(item.id)}>
          {item.name}{selected && <span aria-hidden="true">✓</span>}
        </button>;
      })}
    </div>}
    {current ? <>
      {current.measures.length > 0 && <MeasuresCard key={current.id} category={current.id}
        measures={current.measures} stale={current.measurementsStale} now={now} />}
      {current.stories.map((story) => <StoryCard key={story.id} story={story} now={now}
        engine={engineRef} category={current.id} />)}
      {!current.stories.length && current.status && <div className="news-status" role="status">{current.status}</div>}
    </> : all.map((item) => {
      const story = item.stories[0];
      const featured = item.id === "economy" && item.measures.length ? measureTitle(item.id) : story ? storyTitle(story) : item.status || "—";
      return <article className="news-story" key={item.id}>
        <button type="button" className="news-story-head" onClick={() => onDomain(item.id)}>
          <span><small><b>{item.name}</b>{item.id === "economy" && item.measures.length ? " · 国家统计局"
            : story ? ` · ${storyMeta(story, now)}` : ""}</small><strong>{featured}</strong></span>
          <Chevron dir="right" />
        </button>
      </article>;
    })}
  </section>;
}
