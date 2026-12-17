import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import tos from "@volcengine/tos-sdk";
import { articleUrl, readBbc } from "./bbc-upstream.mjs";

const KEY = "news/bbc/zhongwen.xml";
const MAX_AGE = 24 * 60 * 60 * 1000;

function required(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function tosCache(env = process.env) {
  const bucket = required(env, "BBC_TOS_BUCKET");
  const region = required(env, "BBC_TOS_REGION");
  const client = new tos.TosClient({
    accessKeyId: required(env, "BBC_TOS_ACCESS_KEY_ID"),
    accessKeySecret: required(env, "BBC_TOS_ACCESS_KEY_SECRET"),
    stsToken: env.BBC_TOS_SESSION_TOKEN,
    region,
    endpoint: `tos-${region}.volces.com`,
    requestTimeout: 8000,
    connectionTimeout: 4000,
  });
  return {
    async write(body) {
      await client.putObject({
        bucket, key: KEY, body: Buffer.from(body), contentType: "application/rss+xml; charset=utf-8",
      });
    },
    async read() {
      const { data } = await client.getObjectV2({ bucket, key: KEY, dataType: "buffer" });
      return { body: data.content, writtenAt: Date.parse(data.lastModified) };
    },
  };
}

function authorized(header, token) {
  if (!header || !token) return false;
  const supplied = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function refreshBbc(cache, fetchBbc = readBbc) {
  await cache.write(await fetchBbc());
}

export function createBbcService(cache, { token, fetchBbc = readBbc, now = Date.now } = {}) {
  return async function handle(request, response) {
    function send(status, body, type = "text/plain; charset=utf-8", cacheControl = "no-store") {
      response.writeHead(status, { "Content-Type": type, "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" });
      response.end(body);
    }

    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname === "/health" && request.method === "GET") return send(200, "ok");
      if (url.pathname === "/internal/refresh" && request.method === "POST") {
        if (!authorized(request.headers.authorization, token)) return send(401, "unauthorized");
        await refreshBbc(cache, fetchBbc);
        return send(204);
      }
      if (url.pathname !== "/bbc") return send(404, "not found");
      if (request.method !== "GET") return send(405, "method not allowed");

      const rawArticle = url.searchParams.get("article");
      if (rawArticle !== null) {
        const article = articleUrl(rawArticle);
        if (!article) return send(400, "invalid BBC article");
        return send(200, await fetchBbc(article), undefined, "public, max-age=600");
      }

      const { body, writtenAt } = await cache.read();
      if (!Number.isFinite(writtenAt) || now() - writtenAt > MAX_AGE) return send(503, "BBC feed cache expired");
      response.setHeader("Last-Modified", new Date(writtenAt).toUTCString());
      return send(200, body, "application/rss+xml; charset=utf-8", "public, max-age=60");
    } catch {
      return send(503, "BBC source unavailable");
    }
  };
}

export async function scheduled() {
  await refreshBbc(tosCache());
  return { refreshed: true };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--refresh-once")) await scheduled();
  else {
    const refreshToken = process.env.BBC_REFRESH_TOKEN?.trim();
    const port = Number(process.env.PORT ?? 8080);
    createServer(createBbcService(tosCache(), { token: refreshToken })).listen(port, "0.0.0.0");
  }
}
