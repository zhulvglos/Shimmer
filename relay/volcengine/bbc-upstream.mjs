const FEED = "https://feeds.bbci.co.uk/zhongwen/trad/rss.xml";
const BBC_ARTICLE_HOSTS = new Set(["www.bbc.com", "www.bbc.co.uk", "bbc.com", "bbc.co.uk"]);
const LIMIT = 4 * 1024 * 1024;

export function articleUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port
      || !BBC_ARTICLE_HOSTS.has(url.hostname) || !url.pathname.startsWith("/zhongwen/")) return;
    url.hash = "";
    url.search = "";
    return url;
  } catch {
    return undefined;
  }
}

async function fetchUpstream(url, article) {
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: article ? "text/html" : "application/rss+xml, application/xml, text/xml" },
    });
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get("location");
    if (!location) break;
    const next = new URL(location, url);
    if (article ? !articleUrl(next) : next.href !== FEED) break;
    url = next;
  }
}

export async function readBbc(article) {
  const upstream = await fetchUpstream(article ?? FEED, article);
  if (!upstream?.ok || Number(upstream.headers.get("content-length")) > LIMIT
    || !upstream.body) throw new Error("BBC upstream unavailable");
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMIT) {
      await reader.cancel();
      throw new Error("BBC upstream unavailable");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  if (article ? !/<(?:article|main)\b/i.test(text) : !/<(?:rss|feed)\b/i.test(text)) {
    throw new Error("BBC upstream unavailable");
  }
  return text;
}
