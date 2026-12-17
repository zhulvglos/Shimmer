const { Buffer } = require("node:buffer");

async function runStep(label, operation) {
  try {
    return await operation();
  } catch (error) {
    const code = error.cause?.code ?? error.code ?? error.statusCode ?? error.name;
    const safeCode = /^[A-Za-z0-9_-]{1,80}$/.test(String(code)) ? code : "Error";
    throw new Error(`${label}: ${safeCode}`);
  }
}

async function refreshAndVerify(cache, readBbc) {
  const xml = await runStep("BBC_READ_FAILED", readBbc);
  const items = (xml.match(/<item\b/gi) ?? []).length;
  if (items === 0) throw new Error("BBC_FEED_HAS_NO_ITEMS");

  await runStep("TOS_WRITE_FAILED", () => cache.write(xml));
  const { body, writtenAt } = await runStep("TOS_READ_FAILED", () => cache.read());
  if (!Buffer.from(body).equals(Buffer.from(xml)) || !Number.isFinite(writtenAt)) {
    throw new Error("TOS_CACHE_VERIFICATION_FAILED");
  }

  return { result: "BBC_TOS_OK", items, writtenAt: new Date(writtenAt).toISOString() };
}

exports.refreshAndVerify = refreshAndVerify;

exports.handler = async function handler() {
  const { tosCache } = await import("./server.mjs");
  const { readBbc } = await import("./bbc-upstream.mjs");
  const cache = await runStep("TOS_CONFIG_FAILED", tosCache);
  const outcome = await refreshAndVerify(cache, readBbc);
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(outcome),
  };
};
