import {
  batch, clean, html, httpsUrl, normalizeDate, plain, readSource,
  type Feed, type ModelOffer, type NewsStory, type SourceResponse,
} from "./newsData";

interface Provider {
  source: string;
  pages: string[];
  match?: RegExp;
  releaseIndex?: boolean;
}

const PROVIDERS: Provider[] = [
  { source: "火山引擎", pages: [
    "https://docs.volcengine.com/docs/ark/model-release-announcements?lang=zh",
    "https://docs.volcengine.com/docs/ark/model-pricing?lang=zh",
  ], match: /\/docs\/ark\/(?:[\w-]+)?(?:release|announce|free|trial|promotion)/i },
  { source: "腾讯云", pages: [
    "https://cloud.tencent.com/document/product/1729/97765",
    "https://cloud.tencent.com/document/product/1729/97732",
  ], match: /\/document\/product\/1729\/\d+|\/act\//i },
  { source: "阿里云", pages: [
    "https://help.aliyun.com/zh/model-studio/model-release-notes",
    "https://help.aliyun.com/zh/model-studio/models",
  ], match: /\/notice\/|\/model-studio\//i },
  { source: "DeepSeek", pages: ["https://api-docs.deepseek.com/zh-cn/news/news250528/"], match: /\/zh-cn\/news\/news\d+\/?$/i },
  { source: "GLM", pages: ["https://docs.bigmodel.cn/cn/update/new-releases.md"] },
  { source: "Kimi", pages: ["https://platform.kimi.com/docs/changelog.md"] },
  { source: "StepFun", pages: ["https://platform.stepfun.com/docs/llms.txt", "https://www.stepfun.com/news"],
    match: /\/announcements\/|\/blog\/|\/news\//i },
  { source: "MiniMax", pages: ["https://platform.minimax.io/docs/release-notes/models.md"], releaseIndex: true },
  { source: "MiMo", pages: ["https://mimo.xiaomi.com/zh/", "https://mimo.xiaomi.com/zh/blog/index"], match: /(?:\/blog\/|\/mimo-)/i },
];

const FREE = /限时免费|限免|免费(?:试用|体验|领取|额度|调用|活动|开放)|(?:赠送|赠予).{0,18}(?:token|积分|额度)|free trial|free credits?|free (?:until|for)|limited[- ]time (?:access|free)/i;
const RELEASE = /(?:模型|deepseek|doubao|seed|qwen|hunyuan|glm|kimi|step|mini(?:max)?|mimo|abab).{0,62}(?:正式发布|发布|上线|开放(?:平台|公测|调用)|推出|公测|released?|launch(?:es|ed)?|now available|open[- ]weight)|(?:发布|上线|推出|发布了|introducing|release(?:d)?|launch(?:es|ed)?).{0,58}(?:模型|model|deepseek|doubao|seed|qwen|hunyuan|glm|kimi|step|mini(?:max)?|mimo)/i;
const OTHER_CHANGE = /下线|迁移|降价|价格调整|能力调整|涨价|通知公告|计费方式|retirement|deprecat|pricing adjustment/i;
const DATE_PART = "20\\d{2}[年./-]\\d{1,2}[月./-]\\d{1,2}日?(?:[ T]\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:UTC[+-]\\d{1,2}|[+-]\\d{2}:\\d{2}|Z))?)?";
const END_DATE = new RegExp(`(?:截止(?:到|至|时间)?|截至|到期(?:时间)?|有效期至|免费至|活动(?:结束|时间)[：:\\s]*[^。\\n]{0,42}?(?:至|到|~|～|—)|until|ends?(?: on)?)[：:\\s]*(${DATE_PART})`, "i");
const DATED_HEADING = /^(?:#{2,5}\s+|\*\*)(20\d{2}年\d{1,2}月(?:\d{1,2}日)?|20\d{2}[.\/-]\d{1,2}(?:[.\/-]\d{1,2})?|[A-Z][a-z]{2,9}\.?\s+\d{1,2},\s+20\d{2}|[A-Z][a-z]{2,9}\.?\s+20\d{2})(?:\*\*)?\s*$/;

interface Announcement { title: string; text: string; url: string; date?: string; verified: boolean; release?: boolean }

function extractDeadline(text: string): string | undefined {
  const value = END_DATE.exec(text)?.[1];
  if (!value) return;
  const day = normalizeDate(value.match(/^20\d{2}[年./-]\d{1,2}[月./-]\d{1,2}/)?.[0]);
  const clock = /[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(value);
  if (!day || !clock) return day;
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(value)?.[1]
    ?? (/UTC\+0?8$/.test(value) ? "+08:00" : /UTC-0?([1-9])$/.test(value) ? "-0" + value.at(-1) + ":00" : "+08:00");
  return normalizeDate(`${day}T${clock[1].padStart(2, "0")}:${clock[2]}:${clock[3] ?? "00"}${offset}`);
}

export function offerDetails(title: string, text: string, verified: boolean, release = false): ModelOffer | undefined {
  const value = clean(text);
  const deadline = extractDeadline(value);
  const free = FREE.test(`${title} ${value}`)
    && (!!deadline || /限时|限免|活动期间|试用期|有效期|limited.time|(?:免费|试用|体验).{0,16}\d+\s*(?:小时|天|日|周|个月)|\d+\s*(?:days?|months?|hours?).{0,10}(?:free|trial)/i.test(`${title} ${value}`));
  if (!free && !release && (!RELEASE.test(title) || OTHER_CHANGE.test(title))) return;
  if (!free) return { kind: "release", verified };
  const offerText = value.split(/[。；;\n]/).filter((part) => FREE.test(part) || /赠送|free|额度|限免/i.test(part)).join("。");
  const allowance = /`?([\d.]+\s*(?:万|亿|million|billion|[KMBkmb])?\s*(?:tokens?|积分|次|分钟|元|美元))`?/i.exec(offerText)?.[1];
  const conditions = /(?:适用(?:范围|对象)|参与条件|适用用户|领取条件|仅限|面向|仅对|eligibility)[：:\s]*[^。；;\n]{2,95}/i.exec(value)?.[0];
  const convertsToPaid = /(?:到期后|活动结束后|试用结束后|免费期结束后|超出免费额度后|after the trial)[，,:：\s]*[^。；;\n]{2,100}/i.exec(value)?.[0];
  return { kind: "free", verified, deadline, allowance, conditions, convertsToPaid };
}

function removeMarkdown(text: string) {
  return plain(text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|`|^\s*>\s*|^\s*[-*]\s+/gm, ""));
}

function modelMarkdown(page: SourceResponse, provider: Provider): Announcement[] {
  const source = page.url.replace(/\.md$/, "");
  const blocks: Array<{ date?: string; lines: string[] }> = [];
  for (const line of page.body.split("\n")) {
    const match = DATED_HEADING.exec(line.trim());
    if (match) {
      const month = /^(20\d{2})年(\d{1,2})月$/.exec(match[1]);
      const date = month ? `${month[1]}-${month[2].padStart(2, "0")}` : normalizeDate(match[1]);
      blocks.push({ date, lines: [] });
    } else {
      blocks.at(-1)?.lines.push(line);
    }
  }
  return blocks.flatMap((block) => {
    const sections: string[][] = [[]];
    for (const line of block.lines.map((value) => value.trim()).filter(Boolean)) {
      if (/^#{2,5}\s+/.test(line)) sections.push([line.replace(/^#{2,5}\s+/, "")]);
      else sections.at(-1)?.push(line);
    }
    return sections.flatMap((lines) => {
      const first = lines[0]?.replace(/^>\s*\[card\]\s*/, "") ?? "";
      const title = removeMarkdown(first);
      if (!title) return [];
      const link = /\[[^\]]+\]\((https:\/\/[^)]+)\)/.exec(first)?.[1];
      const url = httpsUrl(link, source) ?? source;
      return [{ title, text: removeMarkdown(lines.join("\n")), url, date: block.date,
        verified: true, release: provider.releaseIndex }];
    });
  });
}

function modelHtml(page: SourceResponse): Announcement[] {
  const dom = html(page.body);
  if (/class=\\"rkb-update/.test(page.body) && !dom.querySelector(".rkb-update-feature")) {
    for (const script of dom.querySelectorAll("script")) {
      const fragment = /"content":("(?:\\.|[^"\\])*")/.exec(script.textContent ?? "")?.[1];
      if (fragment && fragment.includes("rkb-update-feature")) {
        try {
          return modelHtml({ ...page, body: JSON.parse(fragment) as string });
        } catch {
          break;
        }
      }
    }
  }
  const root = dom.querySelector("article, main, [role=main], .article, .rkb-updates") ?? dom.body;
  const dateFrom = (element: Element) => {
    const time = element.querySelector("time");
    const text = time?.getAttribute("datetime") ?? time?.textContent ?? clean(element.textContent);
    return normalizeDate(new RegExp(DATE_PART).exec(text)?.[0]);
  };
  const structured = [...root.querySelectorAll('[data-component-part="update-content"], .rkb-update-feature, tbody tr')];
  if (structured.length) {
    return structured.flatMap((entry) => {
      const block = entry.closest('[data-component-part="update"], .rkb-update') ?? entry.parentElement ?? entry;
      const headings = [...entry.querySelectorAll("h3, h4, td:first-child")];
      return headings.slice(0, 8).flatMap((heading) => {
        const title = clean(heading.textContent);
        if (!title) return [];
        const paragraphs: string[] = [];
        for (let node = heading.nextElementSibling; node && !node.matches("h2, h3, h4"); node = node.nextElementSibling) {
          paragraphs.push(clean(node.textContent));
        }
        const text = paragraphs.join(" ") || clean(entry.textContent);
        const link = httpsUrl(heading.querySelector("a")?.getAttribute("href"), page.url);
        const url = link ?? page.url;
        return [{ title, text, url, date: dateFrom(block), verified: true }];
      });
    });
  }
  const title = clean(root.querySelector("h1")?.textContent);
  if (!title) return [];
  const description = dom.querySelector('meta[property="og:description"], meta[name="description"]')?.getAttribute("content");
  const body = clean(root.textContent);
  const published = dom.querySelector('meta[property="article:published_time"]')?.getAttribute("content");
  return [{ title, text: clean(description) + " " + body, url: page.url,
    date: normalizeDate(published) ?? dateFrom(root), verified: true }];
}

function modelLinks(page: SourceResponse, provider: Provider): Announcement[] {
  const match = provider.match;
  if (!match) return [];
  const urlTitle = (address: string, title: string): Announcement[] => {
    const url = httpsUrl(address, page.url);
    if (!url || !title || !match.test(new URL(url).pathname) || new URL(url).pathname === new URL(page.url).pathname) return [];
    if (!FREE.test(title) && !RELEASE.test(title)) return [];
    const compact = /\/news(\d{2})(\d{2})(\d{2})\/?$/.exec(url);
    const date = compact ? normalizeDate(`20${compact[1]}-${compact[2]}-${compact[3]}`) : undefined;
    return [{ url, title, date, text: title, verified: false }];
  };
  if (page.url.endsWith(".txt")) {
    return [...page.body.matchAll(/^\s*-\s*\[([^\]]+)\]\(([^)]+)\)/gm)].flatMap((entry) => urlTitle(entry[2], entry[1]));
  }
  return [...html(page.body).querySelectorAll("a[href]")].flatMap((link) =>
    urlTitle(link.getAttribute("href") ?? "", clean(link.getAttribute("title") || link.textContent)));
}

async function readProvider(provider: Provider): Promise<NewsStory[]> {
  const pages = await Promise.allSettled(provider.pages.map((url) => readSource(url)));
  const readable = pages.flatMap((page) => page.status === "fulfilled" ? [page.value] : []);
  if (!readable.length) throw new Error("来源暂不可用");
  const entries = readable.flatMap((page) => {
    if (page.url.endsWith(".md")) return modelMarkdown(page, provider);
    return page.url.endsWith(".txt") ? [] : modelHtml(page);
  });
  const links = [...new Map(readable.flatMap((page) => modelLinks(page, provider)).map((item) => [item.url, item])).values()];
  for (const group of batch(links.slice(0, 8), 4)) {
    entries.push(...await Promise.all(group.map(async (candidate) => {
      try {
        const source = await readSource(candidate.url);
        const content = modelHtml(source)[0];
        return content ? { ...content, title: candidate.title, date: candidate.date ?? content.date } : candidate;
      } catch {
        return candidate;
      }
    })));
  }
  if (!entries.length && !links.length) throw new Error("来源暂不可用");
  const minimum = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  return entries.flatMap((entry) => {
    const offer = offerDetails(entry.title, entry.text, entry.verified, entry.release);
    if (!offer || (entry.date && entry.date < minimum && (offer.kind === "release" || !offer.deadline))
      || (!entry.date && offer.kind === "release" && !entry.verified)) return [];
    const title = clean(entry.title.replace(/\s+20\d{2}\/\d{1,2}\/\d{1,2}$/, ""));
    return [{ id: `${entry.url}:${title}`, source: provider.source, title, url: entry.url,
      date: entry.date, lead: entry.text !== title ? entry.text.slice(0, 360) : undefined, offer }];
  }).slice(0, 14);
}

export const MODEL_FEEDS: Feed[] = PROVIDERS.map((provider) => ({
  id: `model-${provider.source}`, category: "model", read: async () => ({ stories: await readProvider(provider) }),
}));
