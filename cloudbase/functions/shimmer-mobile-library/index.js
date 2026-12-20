const { createHash, randomUUID } = require("node:crypto");
const cloudbase = require("@cloudbase/node-sdk");

const collection = "shimmer_mobile_libraries";
const maxBytes = 600 * 1024;

function validEntries(entries) {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return false;
  return Object.entries(entries).every(([id, card]) => {
    if (card === null) return true;
    if (!card || typeof card !== "object" || Array.isArray(card)) return false;
    if ("removedAt" in card) return Number.isSafeInteger(card.removedAt) && card.removedAt > 0;
    return card.id === id && (card.kind === "memos" || card.kind === "notes")
      && typeof card.title === "string" && typeof card.body === "string" && Number.isFinite(card.updatedAt)
      && Array.isArray(card.tags) && card.tags.every((tag) => typeof tag === "string")
      && Array.isArray(card.lines) && card.lines.every((line) => line && typeof line.text === "string" && typeof line.done === "boolean");
  });
}

async function syncLibrary(libraries, uid, event) {
  if (!uid) return { status: 401 };
  if (event?.operation !== "read" && event?.operation !== "write") return { status: 400 };
  const key = createHash("sha256").update(uid).digest("hex").slice(0, 32);
  const query = libraries.where({ _id: key });
  async function findDocument() {
    try {
      const { data } = await query.limit(1).get();
      return data[0];
    } catch (error) {
      if (error?.code === "DOCUMENT_NOT_FOUND") return undefined;
      throw error;
    }
  }
  let document = await findDocument();
  if (!document && event.operation === "read") {
    const first = { _id: key, id: randomUUID(), revision: 0, body: "{}" };
    try {
      await libraries.add(first);
      document = first;
    } catch (error) {
      // Two devices may open a new account together. Use the row the other request created.
      document = await findDocument();
      if (!document) throw error;
    }
  }
  if (!document) return { status: 409 };
  if (event.operation === "read") return { status: 200, snapshot: {
    version: 1, id: document.id, revision: document.revision, entries: JSON.parse(document.body),
  } };

  const changes = event.changes;
  if (!Number.isSafeInteger(changes?.revision) || changes.revision < 0 || !validEntries(changes.entries)) return { status: 400 };
  const body = JSON.stringify(changes.entries);
  if (Buffer.byteLength(body) > maxBytes) return { status: 413 };
  if (document.revision !== changes.revision) return { status: 409 };
  const revision = document.revision + 1;
  const result = await libraries.where({ _id: key, revision: changes.revision }).update({ revision, body });
  if (!result.updated) return { status: 409 };
  return { status: 200, snapshot: { version: 1, id: document.id, revision, entries: changes.entries } };
}

exports.syncLibrary = syncLibrary;
exports.main = async (event, context) => {
  let caller;
  try {
    // The SDK expects JSON text, while the function runtime can pass an object.
    const environment = context?.environment;
    const sdkContext = environment && typeof environment === "object" && !Array.isArray(environment)
      ? { ...context, environment: JSON.stringify(environment) }
      : context;
    caller = cloudbase.getCloudbaseContext(sdkContext);
  } catch (error) {
    if (error?.code === "INVALID_CONTEXT") return { status: 401 };
    throw error;
  }
  const anonymous = ["1", "true"].includes(String(caller.TCB_ISANONYMOUS_USER).toLowerCase())
    || /anonymous/i.test(caller.LOGINTYPE ?? "");
  if (typeof caller.TCB_UUID !== "string" || !caller.TCB_UUID || anonymous) return { status: 401 };
  if (event?.operation !== "read" && event?.operation !== "write") return { status: 400 };

  let step = "connect";
  try {
    const extended = context?.extendedContext;
    const env = extended?.envId || caller.TCB_ENV || caller.SCF_NAMESPACE || cloudbase.SYMBOL_CURRENT_ENV;
    const app = cloudbase.init({ env, context });
    const libraries = app.database().collection(collection);
    step = event.operation;
    return await syncLibrary(libraries, caller.TCB_UUID, event);
  } catch (error) {
    const code = [error?.code, error?.name].find((value) =>
      typeof value === "string" && /^[A-Za-z][A-Za-z0-9_.-]{1,79}$/.test(value));
    console.error("shimmer-mobile-library", { step, code: code ?? "UnknownError" });
    return { status: 503 };
  }
};
