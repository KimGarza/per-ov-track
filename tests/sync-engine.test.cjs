const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");
function fixture() {
  const records = new Map();
  let failSave = false;
  const storage = {
    readStore: async (a) => records.get(a) ?? null,
    writeStore: async (a, v) => {
      if (failSave) throw Error("disk full");
      records.set(a, v);
    },
    deleteStore: async (a) => records.delete(a),
    storageLock: async (a, f) => f(),
  };
  const exports = {};
  let handler = async () => {
    throw Error("offline");
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/services/sync/engine.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      __DEV__: true,
      require: (n) =>
        n.includes("sync-rules")
          ? require("../server/api/sync-rules.mjs")
          : n.includes("diagnostics")
            ? { reportError() {} }
            : n === "expo-crypto"
              ? { randomUUID }
              : n === "./storage"
                ? storage
                : { developmentBrowserHeaders: () => ({}) },
      fetch: (...args) => handler(...args),
      setTimeout,
      clearTimeout,
      AbortController,
      console,
      Date,
      Map,
      Set,
      JSON,
      Promise,
    },
  );
  return {
    engine: exports,
    records,
    setFail: (v) => (failSave = v),
    setHandler: (f) => (handler = f),
  };
}
test("atomic local edit survives restart, disk failure retains original snapshot, and accounts are isolated", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { theme: { name: "petal" } });
  const s = await e.load("one");
  assert.equal(s.pending.length, 1);
  assert.equal(e.visible(s, "theme").name, "petal");
  assert.equal((await e.load("other")).pending.length, 0);
  f.setFail(true);
  await assert.rejects(
    e.edit("one", { theme: { name: "grace" } }),
    /disk full/,
  );
  f.setFail(false);
  assert.equal(e.visible(await e.load("one"), "theme").name, "petal");
  await e.edit("one", { "day:2026-11-01": null });
  assert.equal(e.visible(await e.load("one"), "day:2026-11-01"), null);
});
test("failed upload preserves queue; upload receipt never skips a remote download", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { theme: { name: "petal" } });
  let gets = 0,
    posts = 0;
  f.setHandler(async (url, options) => {
    if (options.method === "POST") {
      posts++;
      if (posts === 1) throw Error("lost response");
      return {
        ok: true,
        status: 200,
        json: async () => ({ value: { name: "petal" }, revision: 10 }),
      };
    }
    gets++;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        generation: 0,
        resets: [],
        boundary: gets > 2 ? 11 : 5,
        cursor: gets > 2 ? 11 : 5,
        more: false,
        changes:
          gets > 2
            ? [{ key: "avatar", value: { id: "dove" }, revision: 11 }]
            : [],
      }),
    };
  });
  await assert.rejects(e.synchronize("one", "https://test", "token"));
  assert.equal((await e.load("one")).pending.length, 1);
  await e.synchronize("one", "https://test", "token");
  const s = await e.load("one");
  assert.equal(s.pending.length, 0);
  assert.equal(e.visible(s, "avatar").id, "dove");
  assert.equal(s.cursor, 11);
});
test("protocol rejection preserves the affected operation internally while unrelated changes upload", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { theme: { name: "petal" } });
  await e.edit("one", { avatar: { id: "heart" } });
  f.setHandler(async (url, o) =>
    o.method === "POST"
      ? JSON.parse(o.body).key === "theme"
        ? {
            ok: false,
            status: 409,
            json: async () => ({
              error: "ENTRY_CONFLICT",
              remote: { value: { name: "grace" }, revision: 1 },
            }),
          }
        : {
            ok: true,
            status: 200,
            json: async () => ({ value: { id: "heart" }, revision: 2 }),
          }
      : {
          ok: true,
          status: 200,
          json: async () => ({
            changes: [],
            resets: [],
            generation: 0,
            cursor: 0,
            boundary: 0,
            more: false,
          }),
        },
  );
  await e.synchronize("one", "https://test", "token");
  const s = await e.load("one");
  assert.equal(s.pending.length, 1);
  assert.equal(s.pending[0].blocked, "protocol-rejected");
  assert.equal(Object.keys(s.conflicts).length, 0);
  assert.equal(e.visible(s, "avatar").id, "heart");
  await e.edit("one", { theme: { name: "grace" } });
  assert.equal((await e.load("one")).pending[0].blocked, undefined);
});
test("snapshot recovery preserves pending edits and current post-reset server records", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { theme: { name: "petal" } });
  let snapped = false;
  f.setHandler(async (url, o) => {
    if (o.method === "POST")
      return {
        ok: true,
        status: 200,
        json: async () => ({ value: { name: "petal" }, revision: 20 }),
      };
    if (url.includes("snapshot=1")) {
      snapped = true;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          documents: [
            {
              key: "day:2026-11-01",
              value: { kind: "menstrual" },
              revision: 10,
            },
          ],
          boundary: 12,
          after: "theme",
          more: false,
        }),
      };
    }
    if (!snapped)
      return {
        ok: false,
        status: 410,
        json: async () => ({ error: "SNAPSHOT_REQUIRED" }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        changes: [],
        resets: [{ generation: 1, revision: 5, from: null, through: null }],
        generation: 1,
        boundary: 20,
        cursor: 20,
        more: false,
      }),
    };
  });
  await e.synchronize("one", "https://test", "token");
  const s = await e.load("one");
  assert.equal(e.visible(s, "day:2026-11-01").kind, "menstrual");
  assert.equal(e.visible(s, "theme").name, "petal");
  assert.equal(s.pending.length, 0);
  assert.equal(s.snapshot, undefined);
});

test("a local save completes during a blocked upload and the newer edit survives its older acknowledgment", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { "day:2026-11-01": { notes: "before", mood: "calm" } });
  let release, entered;
  const waiting = new Promise((r) => (entered = r));
  let posts = 0;
  f.setHandler(async (url, o) => {
    if (o.method === "GET")
      return {
        ok: true,
        status: 200,
        json: async () => ({
          changes: [],
          resets: [],
          generation: 0,
          cursor: 0,
          boundary: 0,
          more: false,
        }),
      };
    const op = JSON.parse(o.body);
    posts++;
    if (posts === 1) {
      entered();
      await new Promise((r) => (release = r));
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ value: op.value, revision: posts }),
    };
  });
  const sync = e.synchronize("one", "https://test", "token");
  await waiting;
  await Promise.race([
    e.edit("one", { "day:2026-11-01": { notes: "newer draft", mood: "calm" } }),
    new Promise((_, reject) =>
      setTimeout(() => reject(Error("local save blocked behind network")), 500),
    ),
  ]);
  assert.equal(
    e.visible(await e.load("one"), "day:2026-11-01").notes,
    "newer draft",
  );
  release();
  await sync;
  const saved = await e.load("one");
  assert.equal(e.visible(saved, "day:2026-11-01").notes, "newer draft");
  assert.equal(saved.pending.length, 0);
  assert.equal(posts, 2);
});
test("a lost acknowledgment freezes the sent operation identity and newer edits rebase after its retry", async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit("one", { theme: { name: "petal" } });
  const sent = [];
  let fail = true;
  f.setHandler(async (url, o) =>
    o.method === "GET"
      ? {
          ok: true,
          status: 200,
          json: async () => ({
            changes: [],
            resets: [],
            generation: 0,
            cursor: 0,
            boundary: 0,
            more: false,
          }),
        }
      : (sent.push(JSON.parse(o.body)),
        fail
          ? Promise.reject(Error("lost"))
          : Promise.resolve({
              ok: true,
              status: 200,
              json: async () => ({
                value: JSON.parse(o.body).value,
                revision: sent.length,
              }),
            })),
  );
  await assert.rejects(e.synchronize("one", "https://test", "token"));
  await e.edit("one", { theme: { name: "grace" } });
  fail = false;
  await e.synchronize("one", "https://test", "token");
  assert.equal(sent[0].id, sent[1].id);
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(e.visible(await e.load("one"), "theme").name, "grace");
});
test("draft persistence is account isolated, survives reload and cannot be erased by acknowledgment of an older support draft", async () => {
  const f = fixture(),
    e = f.engine;
  await e.saveDraft(
    "one",
    "support",
    { message: "old", operationId: "first" },
    {},
  );
  await e.saveDraft(
    "one",
    "support",
    { message: "new", operationId: "second" },
    {},
  );
  await e.discardDraft("one", "support", {
    message: "old",
    operationId: "first",
  });
  assert.equal((await e.load("one")).drafts.support.value.message, "new");
  assert.equal((await e.load("other")).drafts, undefined);
  assert.equal((await e.load("one")).pending.length, 0);
  f.setFail(true);
  await assert.rejects(
    e.saveDraft("one", "support", { message: "failed" }, {}),
  );
  f.setFail(false);
  assert.equal((await e.load("one")).drafts.support.value.message, "new");
});
test("legacy migration records source IDs once and repeated migration never duplicates pending edits", async () => {
  const f = fixture(),
    e = f.engine;
  await e.migrate(
    "one",
    { "day:2026-11-01": { notes: "legacy" } },
    { "day:2026-11-01": "legacy-operation-id" },
  );
  const first = await e.load("one");
  await e.migrate(
    "one",
    { "day:2026-11-01": { notes: "legacy" } },
    { "day:2026-11-01": "legacy-operation-id" },
  );
  const second = await e.load("one");
  assert.equal(first.pending[0].legacyId, "legacy-operation-id");
  assert.equal(first.pending[0].id, second.pending[0].id);
  assert.equal(second.pending.length, 1);
});

test("a remote reset removes affected drafts and rejects late writes from the old generation", async () => {
  const f = fixture(),
    e = f.engine;
  await e.saveDraft("one", "check-in:2026-11-01", { notes: "old" }, {});
  await e.saveDraft("one", "support", { message: "keep" }, {});
  f.setHandler(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      changes: [],
      resets: [
        {
          generation: 1,
          revision: 1,
          from: "2026-11-01",
          through: "2026-11-02",
        },
      ],
      generation: 1,
      cursor: 1,
      boundary: 1,
      more: false,
    }),
  }));
  await e.synchronize("one", "https://test", "token");
  const s = await e.load("one");
  assert.equal(s.drafts["check-in:2026-11-01"], undefined);
  assert.equal(s.drafts.support.value.message, "keep");
  await assert.rejects(
    e.saveDraft("one", "check-in:2026-11-01", { notes: "old" }, {}, 0),
    /entry was cleared/,
  );
});
test("newly downloaded records require a fresh reset review instead of being silently included in deletion", async () => {
  const f = fixture(),
    e = f.engine;
  await e.migrate("one", {});
  let posts = 0;
  f.setHandler(async (url, o) => {
    if (o.method === "POST") {
      posts++;
      throw Error("reset must not be sent");
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        changes: [
          {
            key: "day:2026-11-01",
            value: { notes: "new on another device" },
            revision: 1,
          },
        ],
        resets: [],
        generation: 0,
        cursor: 1,
        boundary: 1,
        more: false,
      }),
    };
  });
  await assert.rejects(
    e.resetOnline("one", "https://test", "token", { scope: "all" }, () => true),
    /Check the selected dates/,
  );
  assert.equal(posts, 0);
  assert.equal(
    e.visible(await e.load("one"), "day:2026-11-01").notes,
    "new on another device",
  );
});

test("a committed check-in removes its matching draft in the same storage write", async () => {
  const f = fixture(), e = f.engine;
  const day = "day:2026-11-01", key = "check-in:2026-11-01";
  const draft = { entry: { notes: "Draft notes" } };
  await e.saveDraft("one", key, draft, {});
  const commit = { generation: 0, draft: { key, value: draft } };
  f.setFail(true);
  await assert.rejects(e.edit("one", { [day]: { notes: "Draft notes" } }, commit), /disk full/);
  let state = await e.load("one");
  assert.equal(state.pending.length, 0);
  assert.equal(state.drafts[key].value.entry.notes, "Draft notes");

  f.setFail(false);
  state = await e.edit("one", { [day]: { notes: "Draft notes" } }, commit);
  assert.equal(state.drafts[key], undefined);
  assert.equal(e.visible(state, day).notes, "Draft notes");

  await e.saveDraft("one", key, { entry: { notes: "Newer draft in another tab" } }, draft);
  state = await e.edit("one", { [day]: { notes: "Earlier draft submitted" } }, commit);
  assert.equal(state.drafts[key].value.entry.notes, "Newer draft in another tab");
});

test("the final save rejects a form opened before the record was cleared", async () => {
  const { engine: e, records } = fixture();
  const day = "day:2026-11-01";
  const state = await e.load("one");
  records.set("one", JSON.stringify({ ...state, generation: 1 }));
  let evaluated = false;
  await assert.rejects(
    e.edit("one", () => {
      evaluated = true;
      return { [day]: { notes: "Cleared note" } };
    }, { generation: 0 }),
    /cleared/,
  );
  assert.equal(evaluated, false);
  assert.equal((await e.load("one")).pending.length, 0);
  const saved = await e.edit("one", { [day]: { notes: "New entry" } }, { generation: 1 });
  assert.equal(e.visible(saved, day).notes, "New entry");
  assert.equal(saved.pending[0].generation, 1);
});

test("blocked calendar reviews identify every date and the editors that can fix it", () => {
  const { engine: e } = fixture();
  const reviews = e.blockedCalendarReviews({ pending: [
    { key: "day:2026-11-03", blocked: "invalid-document", base: {}, value: { reflection: {} } },
    { key: "day:2026-11-01", blocked: "invalid-document", base: { kind: "menstrual" }, value: { kind: "menstrual", diary: "Text" } },
    { key: "day:2026-11-02", blocked: "invalid-document", base: {}, value: { mood: "Calm" } },
    { key: "day:2026-11-02", blocked: "invalid-document", base: {}, value: { diary: "Text" } },
    { key: "day:2026-11-04", base: {}, value: { notes: "Still queued" } },
  ] });
  assert.deepEqual(JSON.parse(JSON.stringify(reviews)), [
    { date: "2026-11-01", editors: ["journal"] },
    { date: "2026-11-02", editors: ["check-in", "journal"] },
    { date: "2026-11-03", editors: ["reflection"] },
  ]);
});

test("encrypted journal conflicts wait for a user choice while other pages keep syncing", async () => {
  const f = fixture(), e = f.engine;
  const key = "journal:2026-11-04:1", second = "journal:2026-11-04:2";
  const mine = { sealed: "local" };
  const theirs = { sealed: "remote", number: 1 };
  await e.edit("one", { [key]: mine, [second]: { sealed: "other" } });
  let conflict = true;
  let uploaded = [];
  f.setHandler(async (_url, options) => {
    if (options.method === "GET") return { ok: true, status: 200, json: async () => ({
      generation: 0, cursor: 0, boundary: 0, more: false, resets: [], changes: [],
    }) };
    const operation = JSON.parse(options.body);
    uploaded.push(operation);
    if (conflict && (operation.key === key || operation.action === "batch")) return {
      ok: false, status: 409, json: async () => ({
        error: "ENTRY_CONFLICT", remote: { key, value: theirs, revision: 10 },
      }),
    };
    return { ok: true, status: 200, json: async () => ({ value: operation.value, revision: 11 }) };
  });
  await e.synchronize("one", "https://test", "token");
  const after = await e.load("one");
  assert.equal(after.conflicts[key].operation.value.sealed, "local");
  assert.equal(after.conflicts[key].remote.value.sealed, "remote");
  assert.equal(after.documents[second].value.sealed, "other");
  await e.synchronize("one", "https://test", "token");
  assert.equal(uploaded.length, 2);
  await e.resolveConflict("one", key, "local");
  conflict = false;
  await e.synchronize("one", "https://test", "token");
  assert.equal(uploaded.at(-1).baseRevision, 10);
  assert.equal((await e.load("one")).documents[key].value.sealed, "local");
});

test("a forced session failure leaves encrypted edits available only to the owner after restart", async () => {
  const { engine, records } = fixture();
  const name = "journal:2026-12-19:1";
  const sealed = { version: 1, keyId: randomUUID(), sealed: "a".repeat(80) };
  await engine.edit("owner", { [name]: sealed });
  engine.simulateJournal("owner", "refresh");
  await assert.rejects(engine.synchronize("owner", "https://example.test", "expired"), e => e.status === 401);
  const restarted = fixture();
  restarted.records.set("owner", records.get("owner"));
  assert.equal((await restarted.engine.load("daughter")).pending.length, 0);
  const saved = await restarted.engine.load("owner");
  assert.equal(saved.pending.length, 1);
  assert.equal(saved.pending[0].value.sealed, sealed.sealed);
});
