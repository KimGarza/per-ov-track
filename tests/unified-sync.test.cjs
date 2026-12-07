const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
async function fixture() {
  const db = new PGlite();
  for (const name of fs
    .readdirSync(path.join(__dirname, "../server/api/migrations"))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await db.exec(
      fs.readFileSync(
        path.join(__dirname, "../server/api/migrations", name),
        "utf8",
      ),
    );
  const { handleUnifiedSync } = await import("../server/api/unified-sync.mjs");
  const { entitledPool } = await import(
    "../server/api/subscription-access.mjs"
  );
  const adapter = {
    query: db.query.bind(db),
    connect: async () => ({ query: db.query.bind(db), release() {} }),
  };
  const uid = randomUUID();
  await db.query(
    "INSERT INTO users(id,cognito_sub,email,billing_id) VALUES($1,'one','one@example.test','one')",
    [uid],
  );
  await db.query(
    "UPDATE subscription_access SET active=true,expires_at=NOW()+INTERVAL '1 day',verified_until=NOW()+INTERVAL '1 day' WHERE user_id=$1",
    [uid],
  );
  const invoke = async (method, body, sub = "one") => {
    const r = await handleUnifiedSync(
      entitledPool(adapter, sub, "dev"),
      sub,
      method,
      body,
    );
    return { status: r.statusCode, ...JSON.parse(r.body) };
  };
  const put = (key, value, base = null, baseRevision = 0, generation = 0) => ({
    id: randomUUID(),
    version: 1,
    key,
    value,
    base,
    baseRevision,
    generation,
  });
  return { db, uid, invoke, put };
}
test("unified server merges independent fields, archives overlapping edits, deduplicates retries, and isolates accounts", async () => {
  const f = await fixture();
  try {
    const a = f.put("day:2026-11-01", {
      kind: "menstrual",
      notes: "first",
      mood: "calm",
    });
    const initial = await f.invoke("POST", a);
    assert.equal(initial.status, 200);
    assert.equal((await f.invoke("POST", a)).revision, initial.revision);
    assert.equal(
      (await f.invoke("POST", { ...a, value: { kind: "ovulation" } })).error,
      "OPERATION_ID_REUSED",
    );
    const x = await f.invoke(
      "POST",
      f.put(a.key, { ...a.value, notes: "phone" }, a.value, initial.revision),
    );
    assert.equal(x.status, 200);
    const y = await f.invoke(
      "POST",
      f.put(a.key, { ...a.value, mood: "happy" }, a.value, initial.revision),
    );
    assert.equal(y.status, 200);
    assert.equal(y.value.notes, "phone");
    assert.equal(y.value.mood, "happy");
    const conflict = await f.invoke(
      "POST",
      f.put(a.key, { ...a.value, notes: "tablet" }, a.value, initial.revision),
    );
    assert.equal(conflict.status, 200);
    assert.equal(conflict.value.notes, "tablet");
    assert.equal(conflict.value.mood, "happy");
    assert.equal(
      (await f.db.query("SELECT count(*)::int AS n FROM sync_recovery")).rows[0]
        .n,
      1,
    );
    assert.equal((await f.invoke("GET", {}, "other")).status, 404);
  } finally {
    await f.db.close();
  }
});
test("pagination, independent upload receipts, and multiple resets preserve unrelated data", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 260; i++) {
      const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
      assert.equal(
        (await f.invoke("POST", f.put("day:" + d, { kind: "menstrual" })))
          .status,
        200,
      );
    }
    const first = await f.invoke("GET", {});
    assert.equal(first.changes.length, 200);
    assert.equal(first.more, true);
    const second = await f.invoke("GET", {
      cursor: first.cursor,
      boundary: first.boundary,
    });
    assert.equal(second.changes.length, 61);
    assert.equal(second.more, false);
    const theme = await f.invoke("POST", f.put("theme", { name: "petal" }));
    assert.equal(theme.status, 200);
    const reset = await f.invoke("POST", {
      id: randomUUID(),
      version: 1,
      action: "reset",
      range: { scope: "all" },
      generation: 0,
      baseRevision: theme.revision,
    });
    assert.equal(reset.status, 200);
    const stale = await f.invoke(
      "POST",
      f.put("day:2025-01-01", { kind: "menstrual" }),
    );
    assert.equal(stale.error, "RESET_GENERATION_CHANGED");
    const changes = await f.invoke("GET", {});
    assert.equal(changes.resets.length, 1);
    assert.equal(
      (await f.db.query("SELECT value FROM sync_documents WHERE key='theme'"))
        .rows[0].value.name,
      "petal",
    );
    assert.equal(
      (
        await f.db.query(
          "SELECT COUNT(*) AS n FROM sync_changes WHERE key LIKE 'day:%' AND value IS NOT NULL AND value<>'null'::jsonb",
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await f.db.close();
  }
});
test("retention requires snapshot recovery, preserves current documents, and accepts edits against current compacted revisions", async () => {
  const f = await fixture();
  try {
    const doc = await f.invoke("POST", f.put("theme", { name: "petal" }));
    await f.db.query(
      "UPDATE sync_changes SET created_at=NOW()-INTERVAL '91 days'",
    );
    await f.db.query(
      "UPDATE sync_receipts SET created_at=NOW()-INTERVAL '91 days'",
    );
    const { compactSync } = await import("../server/api/sync-retention.mjs");
    await compactSync({
      connect: async () => ({ query: f.db.query.bind(f.db), release() {} }),
    });
    assert.equal((await f.invoke("GET", {})).status, 410);
    const snapshot = await f.invoke("GET", { snapshot: "1" });
    assert.ok(
      snapshot.documents.some(
        (d) => d.key === "theme" && d.value.name === "petal",
      ),
    );
    assert.equal(
      (
        await f.invoke(
          "POST",
          f.put("theme", { name: "grace" }, { name: "petal" }, doc.revision),
        )
      ).status,
      200,
    );
  } finally {
    await f.db.close();
  }
});

test("cycle profiles and explicit bleeding positions round-trip; old clients cannot silently erase their meaning", async () => {
  const f = await fixture();
  try {
    const settings = {
      completed: false,
      cycleLength: 31,
      periodLength: 4,
      profileVersion: 2,
      questionnaireStatus: "partial",
      questionnaireStep: 2,
      regularity: "variable",
      contraception: "none",
      pregnant: false,
      postpartum: false,
      breastfeeding: false,
    };
    const profile = await f.invoke("POST", f.put("settings", settings));
    assert.equal(profile.status, 200);
    const day = {
      kind: "menstrual",
      bleedingType: "period",
      periodPosition: "start",
      periodStart: "2026-11-01",
      unexpected: true,
      flow: "light",
    };
    const saved = await f.invoke("POST", f.put("day:2026-11-01", day));
    assert.equal(saved.status, 200);
    const pulled = await f.invoke("GET", {});
    assert.equal(
      pulled.changes.find((x) => x.key === "settings").value.questionnaireStep,
      2,
    );
    assert.equal(
      pulled.changes.find((x) => x.key === "day:2026-11-01").value
        .periodPosition,
      "start",
    );
    const old = await f.invoke(
      "POST",
      f.put(
        "settings",
        { completed: true, cycleLength: 28, periodLength: 5 },
        settings,
        profile.revision,
      ),
    );
    assert.equal(old.status, 200);
    assert.equal(old.value.profileVersion, 2);
    assert.equal(old.value.regularity, "variable");
    const oldDay = await f.invoke(
      "POST",
      f.put(
        "day:2026-11-01",
        { kind: "menstrual", flow: "normal" },
        day,
        saved.revision,
      ),
    );
    assert.equal(oldDay.status, 200);
    assert.equal(oldDay.value.bleedingType, "period");
    const spotting = await f.invoke(
      "POST",
      f.put("day:2026-11-02", {
        kind: "menstrual",
        bleedingType: "spotting",
        periodPosition: "start",
      }),
    );
    assert.equal(spotting.status, 400);
  } finally {
    await f.db.close();
  }
});

test("one reset clears nonconsecutive months and leaves records between them", async () => {
  const f = await fixture();
  try {
    const dates = ["2024-02-29", "2024-03-15", "2024-04-30"];
    let revision;
    for (const day of dates) {
      const result = await f.invoke("POST", f.put(`day:${day}`, { notes: "saved", otherBleeding: 1, otherDischarge: "creamy discharge" }));
      assert.equal(result.status, 200);
      revision = result.revision;
    }
    const operation = {
      id: randomUUID(), version: 1, action: "reset", generation: 0,
      baseRevision: revision, range: { scope: "months", months: ["2024-04", "2024-02"] },
    };
    const reset = await f.invoke("POST", operation);
    assert.equal(reset.status, 200);
    assert.equal(reset.generation, 2);
    assert.equal((await f.invoke("POST", operation)).generation, 2);
    const changes = await f.invoke("GET", { cursor: revision, generation: 0 });
    assert.deepEqual(changes.resets.map(({ from, through }) => [from, through]),
      [["2024-02-01", "2024-02-29"], ["2024-04-01", "2024-04-30"]]);
    assert.deepEqual(changes.changes.map(({ key, value }) => [key, value]),
      [["day:2024-02-29", null], ["day:2024-04-30", null]]);
    const { rows } = await f.db.query("SELECT value FROM sync_documents WHERE key='day:2024-03-15'");
    assert.equal(rows[0].value.otherDischarge, "creamy discharge");
  } finally {
    await f.db.close();
  }
});
