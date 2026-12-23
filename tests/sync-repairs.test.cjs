const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript"),
  { randomUUID } = require("node:crypto");
async function server() {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  for (const name of fs
    .readdirSync("server/api/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await db.exec(fs.readFileSync("server/api/migrations/" + name, "utf8"));
  const uid = randomUUID();
  await db.query(
    "INSERT INTO users(id,cognito_sub,email,billing_id) VALUES($1,'repairs','repairs@example.test','repairs')",
    [uid],
  );
  await db.query(
    "UPDATE subscription_access SET active=true,is_sandbox=true,expires_at=NOW()+INTERVAL '1 day',verified_until=NOW()+INTERVAL '1 day' WHERE user_id=$1",
    [uid],
  );
  const adapter = {
    query: db.query.bind(db),
    connect: async () => ({ query: db.query.bind(db), release() {} }),
  };
  const { handleUnifiedSync } = await import("../server/api/unified-sync.mjs"),
    { entitledPool } = await import("../server/api/subscription-access.mjs");
  return {
    db,
    uid,
    adapter,
    call: async (method, input) => {
      const r = await handleUnifiedSync(
        entitledPool(adapter, "repairs", "dev"),
        "repairs",
        method,
        input,
      );
      return { status: r.statusCode, ...JSON.parse(r.body) };
    },
  };
}
const operation = (key, value, base = null, baseRevision = 0) => ({
  id: randomUUID(),
  version: 1,
  key,
  value,
  base,
  baseRevision,
  generation: 0,
});
test("server repairs: atomic corrections, rollback, retained-base recovery, deletion authority and scoped anchors", async (t) => {
  const f = await server();
  try {
    await t.test(
      "a related multi-record correction commits once and retry does not duplicate revisions",
      async () => {
        const batch = {
          id: randomUUID(),
          version: 1,
          action: "batch",
          operations: [
            operation("day:2026-11-01", {
              kind: "menstrual",
              bleedingType: "period",
              periodPosition: "start",
            }),
            operation("settings", {
              completed: true,
              cycleLength: 28,
              periodLength: 5,
              lastPeriodStart: "2026-11-01",
            }),
          ],
        };
        const r = await f.call("POST", batch);
        assert.equal(r.status, 200);
        assert.equal(r.results.length, 2);
        assert.deepEqual(await f.call("POST", batch), r);
        assert.equal(
          (await f.call("GET", {})).changes.filter(
            (x) => x.key === "day:2026-11-01",
          ).length,
          1,
        );
      },
    );
    await t.test(
      "a rejected batch rolls back every child and its receipts",
      async () => {
        const a = operation("day:2026-11-02", { notes: "must roll back" }),
          bad = operation("day:2026-11-03", { reflection: { completed: 7 } });
        const r = await f.call("POST", {
          id: randomUUID(),
          version: 1,
          action: "batch",
          operations: [a, bad],
        });
        assert.equal(r.status, 400);
        assert.equal(
          (
            await f.db.query(
              "SELECT * FROM sync_receipts WHERE operation_id=$1",
              [a.id],
            )
          ).rows.length,
          0,
        );
        assert.equal(
          (
            await f.db.query(
              "SELECT * FROM sync_documents WHERE key='day:2026-11-02'",
            )
          ).rows.length,
          0,
        );
      },
    );
    await t.test(
      "schema enrichment cannot introduce an invalid stored record",
      async () => {
        const first = await f.call(
          "POST",
          operation("day:2026-09-01", {
            kind: "menstrual",
            flow: "normal",
            bleedingType: "other",
            periodPosition: "unknown",
          }),
        );
        const result = await f.call(
          "POST",
          operation(
            "day:2026-09-01",
            // A spotting first day is now valid; an explicit start combined
            // with an inherited non-period bleeding type remains invalid.
            { kind: "menstrual", flow: "spotting", periodPosition: "start" },
            first.value,
            first.revision,
          ),
        );
        assert.equal(result.status, 400);
        const saved = (
          await f.db.query(
            "SELECT value FROM sync_documents WHERE key='day:2026-09-01'",
          )
        ).rows[0].value;
        assert.equal(saved.flow, "normal");
        assert.equal(saved.bleedingType, "other");
        assert.equal(saved.periodPosition, "unknown");
      },
    );
    await t.test("a stale edit cannot recreate a deleted record", async () => {
      const base = { notes: "original" };
      const first = await f.call("POST", operation("day:2026-10-01", base));
      await f.call(
        "POST",
        operation("day:2026-10-01", null, first.value, first.revision),
      );
      const stale = await f.call(
        "POST",
        operation(
          "day:2026-10-01",
          { notes: "offline" },
          first.value,
          first.revision,
        ),
      );
      assert.equal(stale.status, 200);
      assert.equal(stale.value, null);
      assert.equal(
        (
          await f.db.query(
            "SELECT count(*)::int AS n FROM sync_recovery WHERE key='day:2026-10-01'",
          )
        ).rows[0].n,
        0,
      );
    });
    await t.test(
      "independent old offline fields merge after base history retention",
      async () => {
        const first = await f.call(
          "POST",
          operation("day:2026-10-02", { notes: "first", mood: "calm" }),
        );
        await f.call(
          "POST",
          operation(
            "day:2026-10-02",
            { ...first.value, mood: "happy" },
            first.value,
            first.revision,
          ),
        );
        await f.db.query(
          "UPDATE sync_changes SET created_at=NOW()-INTERVAL '91 days'",
        );
        const { compactSync } = await import(
          "../server/api/sync-retention.mjs"
        );
        await compactSync(f.adapter);
        const r = await f.call(
          "POST",
          operation(
            "day:2026-10-02",
            { ...first.value, notes: "offline" },
            first.value,
            first.revision,
          ),
        );
        assert.equal(r.status, 200);
        assert.equal(r.value.notes, "offline");
        assert.equal(r.value.mood, "happy");
      },
    );
    await t.test(
      "range clearing also removes profile anchors and retained recovery content in that range",
      async () => {
        const state = (
          await f.db.query("SELECT * FROM sync_accounts WHERE user_id=$1", [
            f.uid,
          ])
        ).rows[0];
        const r = await f.call("POST", {
          id: randomUUID(),
          version: 1,
          action: "reset",
          range: { scope: "from", from: "2026-11-01", through: "2026-11-01" },
          generation: Number(state.generation),
          baseRevision: Number(state.revision),
        });
        assert.equal(r.status, 200);
        const settings = (
          await f.db.query(
            "SELECT value FROM sync_documents WHERE key='settings'",
          )
        ).rows[0].value;
        assert.equal(settings.lastPeriodStart, undefined);
        assert.equal(settings.cycleLength, 28);
      },
    );
  } finally {
    await f.db.close();
  }
});
test("semantic comparison merges independent settings and rejects malformed structures", async () => {
  const { mergeDocument } = await import("../server/api/sync-rules.mjs");
  const { validateDocument } = await import("../server/api/unified-sync.mjs");
  const base = { completed: true, cycleLength: 28, periodLength: 5 };
  const r = mergeDocument(
    base,
    { ...base, questionnaireStatus: "skipped" },
    { ...base, cycleLength: 31 },
    "settings",
  );
  assert.equal(r.conflict, undefined);
  assert.equal(r.value.cycleLength, 31);
  assert.equal(r.value.questionnaireStatus, "skipped");
  for (const value of [
    { reflection: { completed: 3 } },
    { diaryStyle: { font: 17, ink: [] } },
    { kind: "menstrual", confirmed: "yes" },
  ])
    assert.equal(validateDocument("day:2026-12-01", value), false);
  assert.equal(
    validateDocument("settings", { cycleLength: 15, periodLength: 20 }),
    false,
  );
});
function engine() {
  const records = new Map();
  let handler = async () => {
    throw Error("offline");
  };
  const exports = {};
  const storage = {
    readStore: async (a) => records.get(a) ?? null,
    writeStore: async (a, v) => records.set(a, v),
    storageLock: async (a, f) => f(),
    networkLock: async (a, f) => f(),
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/services/sync/engine.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      require: (n) =>
        n === "expo-crypto"
          ? { randomUUID }
          : n === "./storage"
            ? storage
            : n.includes("sync-rules")
              ? require("../server/api/sync-rules.mjs")
              : n.includes("diagnostics")
                ? { reportError() {} }
                : {},
      fetch: (...args) => handler(...args),
      setTimeout,
      clearTimeout,
      AbortController,
      Date,
      Map,
      Set,
      JSON,
      Promise,
    },
  );
  return { e: exports, records, setHandler: (f) => (handler = f) };
}
const response = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const emptyPull = () =>
  response({
    changes: [],
    resets: [],
    generation: 0,
    cursor: 0,
    boundary: 0,
    more: false,
  });
test("invalid queued records do not prevent unrelated changes and stay preserved", async () => {
  const f = engine();
  await f.e.edit("one", { "day:2026-12-01": { bad: true } });
  await f.e.edit("one", { theme: { name: "grace" } });
  const posts = [];
  f.setHandler(async (url, o) => {
    if (o.method === "GET") return emptyPull();
    const op = JSON.parse(o.body);
    posts.push(op.key);
    return op.key.startsWith("day:")
      ? response({ error: "Invalid document" }, 400)
      : response({ value: op.value, revision: 1 });
  });
  const s = await f.e.synchronize("one", "https://test", "token");
  assert.deepEqual(posts, ["day:2026-12-01", "theme"]);
  assert.equal(s.pending.length, 1);
  assert.equal(s.pending[0].blocked, "invalid-document");
  assert.equal(f.e.visible(s, "theme").name, "grace");
  assert.deepEqual(Array.from(f.e.blockedCycleKeys(s)), ["day:2026-12-01"]);
  assert.equal(f.e.visible(s, "day:2026-12-01").bad, true);

  await f.e.edit("one", { "day:2026-12-01": { notes: "Corrected" } });
  f.setHandler(async (_, options) => {
    if (options.method === "GET") return emptyPull();
    const operation = JSON.parse(options.body);
    assert.equal(operation.base, null);
    assert.equal(operation.value.notes, "Corrected");
    return response({ value: operation.value, revision: 2 });
  });
  const repaired = await f.e.synchronize("one", "https://test", "token");
  assert.deepEqual(Array.from(f.e.blockedCycleKeys(repaired)), []);
  assert.equal(repaired.pending.length, 0);
  assert.equal(f.e.visible(repaired, "day:2026-12-01").notes, "Corrected");
});
test("legacy cloud choice cannot roll back a newer downloaded revision", async () => {
  const f = engine(),
    s = await f.e.load("one");
  s.cursor = 2;
  s.documents.theme = { value: { name: "sanctuary" }, revision: 2 };
  s.conflicts.theme = {
    operation: {
      ...operation("theme", { name: "petal" }),
      device: s.device,
      createdAt: new Date().toISOString(),
    },
    remote: { value: { name: "grace" }, revision: 1 },
    reason: "ENTRY_CONFLICT",
  };
  f.records.set("one", JSON.stringify(s));
  await f.e.resolveConflict("one", "theme", "remote");
  const after = await f.e.load("one");
  assert.equal(after.documents.theme.revision, 2);
  assert.equal(f.e.visible(after, "theme").name, "sanctuary");
});
test("diagnostics retain useful classifications without logging private payloads", () => {
  const lines = [],
    exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/services/diagnostics.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      Date,
      Error,
      console: { warn: (...a) => lines.push(JSON.stringify(a)) },
    },
  );
  exports.reportError(
    "sync-upload",
    Error("private journal text and bearer token"),
    { status: 503, requestId: "correlation-123" },
  );
  assert.ok(lines[0].includes("correlation-123"));
  assert.ok(!lines[0].includes("private journal text"));
  assert.equal(exports.diagnosticEvents().length, 1);
});

for (const [range, resets] of [
  [{ scope: "all" }, [{ generation: 1, revision: 2, from: null, through: null }]],
  [{ scope: "months", months: ["2026-10", "2026-12"] }, [
    { generation: 1, revision: 2, from: "2026-10-01", through: "2026-10-31" },
    { generation: 2, revision: 2, from: "2026-12-01", through: "2026-12-31" },
  ]],
]) {
test(`a new explicit edit and draft survive an in-flight ${range.scope} reset`, async () => {
  const f = engine(),
    e = f.e;
  await e.edit("one", { "day:2026-12-01": { notes: "old" } });
  let s = await e.load("one");
  s.documents["day:2026-12-01"] = { value: { notes: "old" }, revision: 1 };
  s.pending = [];
  s.cursor = 1;
  s.hydrated = true;
  s.reset = {
    id: randomUUID(),
    version: 1,
    action: "reset",
    range,
    generation: 0,
    baseRevision: 1,
  };
  f.records.set("one", JSON.stringify(s));
  let release, started;
  const posted = new Promise((r) => (started = r)),
    held = new Promise((r) => (release = r));
  let resetDone = false,
    serverValue = null,
    serverRevision = 2;
  f.setHandler(async (url, o) => {
    if (o.method === "GET")
      return response({
        changes: resetDone
          ? [
              {
                key: "day:2026-12-01",
                value: serverValue,
                revision: serverRevision,
              },
            ]
          : [],
        resets: resetDone ? resets : [],
        generation: resetDone ? resets.length : 0,
        cursor: resetDone ? serverRevision : 1,
        boundary: resetDone ? serverRevision : 1,
        more: false,
      });
    const body = JSON.parse(o.body);
    if (body.action === "reset") {
      started();
      await held;
      resetDone = true;
      return response({ reset: true, generation: resets.length });
    }
    assert.equal(body.generation, resets.length);
    assert.equal(body.base, null);
    assert.equal(body.baseRevision, 2);
    serverValue = body.value;
    serverRevision = 3;
    return response({ value: body.value, revision: 3 });
  });
  const worker = e.synchronize("one", "https://test", "token");
  await posted;
  await e.edit("one", { "day:2026-12-01": { notes: "new after clearing" } });
  await e.saveDraft("one", "check-in:2026-12-01", { notes: "new draft" }, {});
  release();
  await worker;
  s = await e.load("one");
  assert.equal(e.visible(s, "day:2026-12-01").notes, "new after clearing");
  assert.equal(s.pending.length, 0);
  assert.equal(s.drafts["check-in:2026-12-01"].value.notes, "new draft");
});
}

test("a changed clinical marking stays coherent without overwriting an independent remote note", async () => {
  const { mergeDocument } = await import("../server/api/sync-rules.mjs");
  const base = { kind: "menstrual", flow: "normal", notes: "first" },
    local = { kind: "ovulation", mucus: "stretchy", notes: "first" },
    remote = { ...base, notes: "other device" };
  const r = mergeDocument(base, local, remote, "day:2026-12-01", true);
  assert.equal(r.value.kind, "ovulation");
  assert.equal(r.value.flow, undefined);
  assert.equal(r.value.mucus, "stretchy");
  assert.equal(r.value.notes, "other device");
});

test("a cycle-only reset keeps an offline diary edit and removes its old cycle marking", async () => {
  const f = engine(), day = "day:2026-12-01";
  let s = await f.e.load("one");
  s.documents[day] = { value: { kind: "menstrual", diary: "old" }, revision: 1 };
  s.cursor = 1;
  f.records.set("one", JSON.stringify(s));
  await f.e.edit("one", { [day]: { kind: "menstrual", diary: "offline entry" } });
  await f.e.saveDraft("one", "diary:2026-12-01", { entry: "saved draft" }, {});
  let result = { diary: "old", notes: "added on another device" };
  let revision = 2;
  f.setHandler(async (_, options) => {
    if (options.method === "GET") return response({
      changes: [{ key: day, value: result, revision }],
      resets: [{ generation: 1, revision: 2, from: null, through: null, mode: "cycle" }],
      cursor: revision, boundary: revision, generation: 1, more: false,
    });
    const op = JSON.parse(options.body);
    assert.equal(op.value.kind, undefined);
    assert.equal(op.value.diary, "offline entry");
    assert.equal(op.value.notes, "added on another device");
    assert.equal(op.generation, 1);
    result = op.value;
    return response({ value: result, revision: ++revision });
  });
  s = await f.e.synchronize("one", "https://test", "token");
  assert.equal(s.pending.length, 0);
  assert.equal(s.drafts["diary:2026-12-01"].value.entry, "saved draft");
  assert.equal(f.e.visible(s, day).kind, undefined);
  assert.equal(f.e.visible(s, day).diary, "offline entry");
});
