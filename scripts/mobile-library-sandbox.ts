import { randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Plugin } from "vite";

type Snapshot = { version: 1; id: string; revision: number; entries: Record<string, unknown> };
const limit = 2 * 1024 * 1024;

export function mobileLibrarySandbox(code: string, file: string): Plugin {
  function write(snapshot: Snapshot) {
    writeFileSync(file + ".pending", JSON.stringify(snapshot), { mode: 0o600 });
    renameSync(file + ".pending", file);
  }

  return {
    name: "shimmer-mobile-library-sandbox",
    apply: "serve",
    configureServer(server) {
      if (!existsSync(file)) write({ version: 1, id: randomUUID(), revision: 0, entries: {} });
      const authorization = Buffer.from("Bearer " + code);
      server.middlewares.use("/api/mobile-library", async (req, res) => {
        const respond = (status: number, data: unknown) => {
          res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          res.end(JSON.stringify(data));
        };
        const actual = Buffer.from(req.headers.authorization ?? "");
        if (actual.length !== authorization.length || !timingSafeEqual(actual, authorization)) {
          respond(401, {});
          return;
        }
        try {
          if (req.method === "GET") {
            respond(200, JSON.parse(readFileSync(file, "utf8")));
            return;
          }
          if (req.method !== "PUT") { respond(405, {}); return; }
          const chunks: Buffer[] = [];
          let bytes = 0;
          for await (const chunk of req) {
            const buffer = Buffer.from(chunk);
            bytes += buffer.length;
            if (bytes > limit) { respond(413, {}); return; }
            chunks.push(buffer);
          }
          const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (!Number.isSafeInteger(input?.revision) || !input.entries || typeof input.entries !== "object" || Array.isArray(input.entries)) {
            respond(400, {});
            return;
          }
          const current = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
          if (input.revision !== current.revision) { respond(409, {}); return; }
          const next = { ...current, revision: current.revision + 1, entries: input.entries };
          write(next);
          respond(200, next);
        } catch {
          respond(500, {});
        }
      });
    },
  };
}
