import { articleUrl, readBbc } from "./volcengine/bbc-upstream.mjs";

export default {
  async fetch(request, _env, context) {
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const url = new URL(request.url);
    if (url.pathname !== "/bbc") return new Response(null, { status: 404 });
    const rawArticle = url.searchParams.get("article");
    const article = rawArticle === null ? undefined : articleUrl(rawArticle);
    if (rawArticle !== null && !article) return new Response(null, { status: 400 });
    url.search = "";
    if (article) url.searchParams.set("article", article.href);
    const key = new Request(url.href);
    const cache = caches.default;
    try {
      const cached = await cache.match(key);
      if (cached) return cached;
      const text = await readBbc(article);
      const response = new Response(text, { headers: {
        "Content-Type": article ? "text/plain; charset=utf-8" : "application/rss+xml; charset=utf-8",
        "Cache-Control": article ? "public, max-age=3600" : "public, max-age=600",
        "X-Content-Type-Options": "nosniff",
      } });
      context.waitUntil(cache.put(key, response.clone()));
      return response;
    } catch {
      return new Response(null, { status: 502 });
    }
  },
};
