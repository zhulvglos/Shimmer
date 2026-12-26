import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
try {
  const { localEntries, mergeCardEntries, mergeEntries, fingerprints, retainCardDeletions, syncCards } =
    await server.ssrLoadModule("/src/nutstoreSync.ts");
  const { reconcileMobileLibrary } = await server.ssrLoadModule("/src/mobileLibrary.ts");

  const card = {
    id: "target", kind: "memos", title: "演示便签", body: "", tags: [], lines: [],
    createdAt: 100, updatedAt: 201, deletedAt: 200,
  };
  const keep = { ...card, id: "keep", title: "保留的便签", deletedAt: undefined };
  const old = localEntries([card, keep]);
  const deletion = { removedAt: 300 };
  const pending = localEntries([keep], {}, [], { target: 300 });
  const mobile = await reconcileMobileLibrary({ entries: pending, base: await fingerprints(old) }, old);
  assert.deepEqual(mobile.entries.target, deletion);
  assert.deepEqual(syncCards(mobile.entries, []).map(({ id }) => id), ["keep"]);

  // A device with an old copy, even with a clock ahead of the remover, cannot reinsert the card.
  const stale = localEntries([{ ...card, title: "旧设备上的修改", updatedAt: 800, deletedAt: undefined }, keep]);
  const alreadyAcknowledged = await fingerprints(mobile.entries);
  for (const [local, remote] of [[stale, mobile.entries], [mobile.entries, stale]]) {
    const fromPhone = await reconcileMobileLibrary({ entries: local, base: alreadyAcknowledged }, remote);
    const fromNutstore = await mergeCardEntries(local, remote, alreadyAcknowledged);
    assert.deepEqual(fromPhone.entries.target, deletion);
    assert.deepEqual(fromNutstore.entries.target, deletion);
    assert.equal(Object.keys(fromPhone.entries).length, 2);
    assert.equal(Object.keys(fromNutstore.entries).length, 2);
  }

  // A Windows client must carry an incoming deletion to the other channel,
  // even if the deleted card was already absent on that Windows client.
  const previous = { other: 450 };
  const retained = retainCardDeletions(mobile.entries, previous);
  assert.equal(retained.target, 300);
  assert.equal(retained.other, 450);
  assert.equal(retainCardDeletions({ target: { removedAt: 250 } }, retained), retained);
  const bridged = localEntries(syncCards(mobile.entries, []), {}, [], retained);
  const outgoing = await mergeCardEntries(bridged, stale);
  assert.deepEqual(outgoing.entries.target, deletion);
  assert.equal(outgoing.entries.keep.title, keep.title);

  // Legacy deletions remain readable, and the recording merge still prefers the newer revision.
  const legacy = await mergeCardEntries({ target: null }, { target: card });
  assert.equal(legacy.entries.target, null);
  const recording = { id: "recording", updatedAt: 400, audio: "audio-key" };
  const mergedAudio = await mergeEntries({ recording }, { recording: { removedAt: 300 } });
  assert.equal(mergedAudio.entries.recording, recording);

  console.log("PASS: permanent deletion crosses both sync channels, survives stale edits, and keeps other cards.");
} finally {
  await server.close();
}
