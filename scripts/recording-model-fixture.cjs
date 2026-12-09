const { createServer } = require("node:http");

createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  const send = (status, value) => {
    response.writeHead(status);
    response.end(JSON.stringify(value));
  };
  try {
    if (request.url === "/health") return send(200, { ok: true });
    if (request.headers.authorization !== "Bearer shimmer-test-key") return send(401, { error: "Invalid credential" });
    const buffers = [];
    for await (const chunk of request) buffers.push(chunk);
    const body = Buffer.concat(buffers);
    if (request.url === "/v1/audio/transcriptions") {
      if (!String(request.headers["content-type"]).startsWith("multipart/form-data") ||
          !body.includes(Buffer.from('name="model"'))) return send(400, { error: "Invalid multipart body" });
      if (body.includes(Buffer.from("reject-audio"))) return send(429, { error: "No test quota" });
      if (body.includes(Buffer.from("RIFF"))) return send(200, { text: "Connection voice sample received" });
      if (!body.includes(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return send(400, { error: "Audio file missing" });
      return send(200, { text: "Shimmer recording transcript" });
    }
    if (request.url === "/v1/chat/completions") {
      const payload = JSON.parse(body);
      if (!payload.messages?.some((message) => message.role === "user" && message.content)) {
        return send(400, { error: "No source text" });
      }
      return send(200, { choices: [{ message: { content: "Shimmer recording summary" } }] });
    }
    send(404, { error: "Unknown API path" });
  } catch {
    send(500, { error: "Invalid test request" });
  }
}).listen(19345, "127.0.0.1");
