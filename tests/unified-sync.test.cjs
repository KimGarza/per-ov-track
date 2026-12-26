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
    "UPDATE subscription_access SET active=true,is_sandbox=true,expires_at=NOW()+INTERVAL '1 day',verified_until=NOW()+INTERVAL '1 day' WHERE user_id=$1",
    [uid],
  );
  const invoke = async (method, body, sub = "one", accountJournalKeys) => {
    const r = await handleUnifiedSync(
      entitledPool(adapter, sub, "dev"),
      sub,
      method,
      body,
      accountJournalKeys,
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
  return { db, adapter, uid, invoke, put };
}

test("journal backfill preserves existing pages and reserves unique numbers across edits and cycle clears", async () => {
  const f = await fixture();
  const firstDay = "day:2026-11-02";
  const secondDay = "day:2026-11-03";
  const style = (pages, bookPages) => ({ font: "theme", ink: "text", highlight: "none", pages, bookPages });
  const legacy = day => ({ diaryStyle: style({ 3: { title: day, entry: "Saved text" } }) });
  try {
    await f.db.query("INSERT INTO sync_accounts(user_id,revision) VALUES($1,2)", [f.uid]);
    await f.db.query(
      "INSERT INTO sync_documents(user_id,key,value,revision) VALUES($1,$2,$3,1),($1,$4,$5,2)",
      [f.uid, firstDay, JSON.stringify(legacy("First")), secondDay, JSON.stringify(legacy("Second"))],
    );
    const result = await f.invoke("GET", { snapshot: "1" });
    assert.equal(result.status, 200);
    const [first, second] = result.documents.filter(doc => doc.key.startsWith("day:"));
    assert.deepEqual(first.value.diaryStyle.bookPages[3], { number: 3 });
    assert.deepEqual(second.value.diaryStyle.bookPages[3], { number: 4 });
    assert.equal(first.value.diaryStyle.pages[3].title, "First");
    assert.equal(second.value.diaryStyle.pages[3].entry, "Saved text");

    const change = f.put(firstDay, { diaryStyle: style({
      3: { title: "First", entry: "Edited text" },
      4: { title: "New page", entry: "New text" },
    }, { 3: { number: 4 }, 4: { number: 3 } }) }, first.value, first.revision);
    const saved = await f.invoke("POST", change);
    assert.equal(saved.status, 200);
    assert.equal(saved.value.diaryStyle.bookPages[3].number, 3);
    assert.ok(Number.isFinite(Date.parse(saved.value.diaryStyle.bookPages[3].modifiedAt)));
    assert.deepEqual(saved.value.diaryStyle.bookPages[4], { number: 5 });
    assert.deepEqual((await f.invoke("POST", change)).value, saved.value);

    const cleared = await f.invoke("POST", {
      id: randomUUID(), version: 1, action: "reset", generation: 0, baseRevision: saved.revision,
      range: { scope: "all", mode: "cycle" },
    });
    assert.equal(cleared.status, 200);
    const refreshed = await f.invoke("GET", { snapshot: "1" });
    const restored = refreshed.documents.find(doc => doc.key === firstDay).value;
    assert.deepEqual(restored.diaryStyle, saved.value.diaryStyle);
  } finally { await f.db.close(); }
});

test("stale clients can save different journal pages for one date without dropping either page", async () => {
  const f = await fixture();
  const key = "day:2026-11-09";
  const write = (slot, title) => f.put(key, {
    diaryStyle: { font: "theme", ink: "text", highlight: "none", pages: { [slot]: { title, entry: title } } },
  });
  try {
    const first = await f.invoke("POST", write(2, "One"));
    assert.equal(first.status, 200);
    const second = await f.invoke("POST", write(3, "Two"));
    assert.equal(second.status, 200);
    assert.deepEqual(second.value.diaryStyle.pages, { 2: { title: "One", entry: "One" }, 3: { title: "Two", entry: "Two" } });
    const numbers = second.value.diaryStyle.bookPages;
    assert.equal(numbers[2].number, first.value.diaryStyle.bookPages[2].number);
    assert.notEqual(numbers[2].number, numbers[3].number);
  } finally { await f.db.close(); }
});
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
    assert.equal(spotting.status, 200);
    assert.equal(spotting.value.periodPosition, "start");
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

test("deleting days clears direct and batch replay values while keeping other entries", async () => {
  const f = await fixture();
  try {
    const operations = ["2026-11-01", "2026-11-02", "2026-11-03"].map((date) =>
      f.put("day:" + date, { diary: "Saved diary for " + date }),
    );
    const batch = { id: randomUUID(), version: 1, action: "batch", operations };
    const original = await f.invoke("POST", batch);
    assert.equal(original.status, 200);
    assert.equal((await f.invoke("POST", f.put(operations[0].key, null,
      operations[0].value, original.results[0].revision))).status, 200);
    const cleared = await f.invoke("POST", {
      id: randomUUID(), version: 1, action: "reset", generation: 0,
      baseRevision: (await f.invoke("GET", {})).boundary,
      range: { scope: "from", from: "2026-11-02", through: "2026-11-02" },
    });
    assert.equal(cleared.status, 200);

    const replay = (await f.invoke("POST", batch)).results;
    assert.deepEqual(replay.map(x => x.revision), original.results.map(x => x.revision));
    assert.deepEqual(replay.map(x => x.value), [null, null, original.results[2].value]);
    assert.equal((await f.invoke("POST", operations[0])).value, null);
    assert.equal((await f.invoke("POST", operations[1])).value, null);

    // Simulate a pre-fix grouped receipt then run the migration over it.
    const reinserted = await f.invoke("POST", f.put(operations[0].key, { diary: "New diary" }, null, 0, cleared.generation));
    assert.equal(reinserted.status, 200);
    await f.db.query("UPDATE sync_receipts SET result=$2::jsonb WHERE operation_id=$1",
      [batch.id, JSON.stringify({ batch: true, results: original.results })]);
    await f.db.exec(fs.readFileSync(path.join(__dirname, "../server/api/migrations/023_scrub_cleared_batch_receipts.sql"), "utf8"));
    assert.deepEqual((await f.invoke("POST", batch)).results.map(x => x.value),
      [null, null, original.results[2].value]);
    assert.equal((await f.invoke("POST", f.put(operations[0].key, { diary: "New diary" }, null, 0, cleared.generation))).status, 200);
    assert.equal((await f.db.query("SELECT value FROM sync_documents WHERE user_id=$1 AND key=$2",
      [f.uid, operations[0].key])).rows[0].value.diary, "New diary");
  } finally {
    await f.db.close();
  }
});

test("large multilingual diary histories complete delta sync, snapshot restore, and export across byte-bounded pages", async () => {
  const f = await fixture();
  const count = 115;
  const diary = "界".repeat(20000);
  try {
    await f.invoke("GET", {});
    await f.db.query("DELETE FROM sync_changes WHERE user_id=$1", [f.uid]);
    await f.db.query("DELETE FROM sync_documents WHERE user_id=$1", [f.uid]);
    await f.db.query(`INSERT INTO sync_documents(user_id,key,value,revision)
      SELECT $1,'day:'||to_char(date '2025-01-01'+n,'YYYY-MM-DD'),jsonb_build_object('diary',$2::text),n
      FROM generate_series(1,$3::int) AS n`, [f.uid, diary, count]);
    await f.db.query(`INSERT INTO sync_changes(user_id,revision,key,value,generation)
      SELECT user_id,revision,key,value,0 FROM sync_documents WHERE user_id=$1`, [f.uid]);
    await f.db.query("UPDATE sync_accounts SET revision=$2 WHERE user_id=$1", [f.uid, count]);

    async function collect(getPage) {
      const keys = [];
      let cursor;
      let pages = 0;
      do {
        assert.ok(++pages < 20, "Pagination must make forward progress");
        const { rows, next, envelope } = await getPage(cursor);
        assert.ok(Buffer.byteLength(JSON.stringify({ body: JSON.stringify(envelope) })) < 4 * 1024 * 1024);
        for (const row of rows) {
          assert.equal(row.value.diary, diary);
          keys.push(row.key);
        }
        cursor = next;
      } while (cursor);
      assert.ok(pages > 1);
      assert.equal(keys.length, count);
      assert.equal(new Set(keys).size, count);
      return keys;
    }
    const delta = await collect(async (cursor) => {
      const page = await f.invoke("GET", cursor ?? {});
      assert.equal(page.status, 200);
      return { rows: page.changes, next: page.more && { cursor: page.cursor, boundary: page.boundary }, envelope: page };
    });
    const snapshot = await collect(async (cursor) => {
      const page = await f.invoke("GET", { snapshot: "1", ...cursor });
      assert.equal(page.status, 200);
      return { rows: page.documents, next: page.more && { after: page.after, boundary: page.boundary }, envelope: page };
    });
    const { exportAccountPage } = await import("../server/api/account-export.mjs");
    const exported = await collect(async (cursor) => {
      const { status, body } = await exportAccountPage(f.adapter, "one", cursor);
      assert.equal(status, 200);
      return { rows: body.documents, next: body.nextCursor, envelope: body };
    });
    assert.deepEqual(snapshot, delta);
    assert.deepEqual(exported, delta);
  } finally {
    await f.db.close();
  }
});

test("clear only cycle data keeps journal writing, notes, reflections, and preferences", async () => {
  const f = await fixture();
  try {
    const day = f.put("day:2026-11-01", {
      kind: "menstrual", flow: "normal", periodPosition: "start",
      diary: "Keep the journal", notes: "Keep the notes",
      reflection: { pattern: "keep", action: "reflect", completed: [] },
    });
    const settings = f.put("settings", {
      completed: true, cycleLength: 30, periodLength: 5, lastPeriodStart: "2026-11-01",
    });
    const batch = { id: randomUUID(), version: 1, action: "batch", operations: [day, settings] };
    assert.equal((await f.invoke("POST", batch)).status, 200);
    let view = await f.invoke("GET", {});
    assert.equal((await f.invoke("POST", {
      action: "reset", id: randomUUID(), version: 1, generation: 0,
      baseRevision: view.boundary, range: { scope: "all", mode: "cycle" },
    })).status, 200);

    const snapshot = await f.invoke("GET", { snapshot: "1" });
    const keptDay = snapshot.documents.find(item => item.key === day.key).value;
    assert.deepEqual(keptDay, {
      diary: "Keep the journal", notes: "Keep the notes",
      diaryStyle: { font: "theme", ink: "text", highlight: "none", bookPages: { 1: { number: 1 } } },
      reflection: { pattern: "keep", action: "reflect", completed: [] },
    });
    const keptSettings = snapshot.documents.find(item => item.key === "settings").value;
    assert.equal(keptSettings.cycleLength, 30);
    assert.equal(keptSettings.completed, true);
    assert.equal(keptSettings.lastPeriodStart, undefined);
    const replay = await f.invoke("POST", batch);
    assert.deepEqual(replay.results.map(item => item.value), [null, null]);
    view = await f.invoke("GET", {});
    assert.equal(view.resets[0].mode, "cycle");
    assert.equal((await f.invoke("POST", {
      action: "reset", id: randomUUID(), version: 1, generation: 1,
      baseRevision: view.boundary, range: { scope: "all", mode: "all" },
    })).status, 200);
    const cleared = await f.invoke("GET", { snapshot: "1" });
    assert.equal(cleared.documents.find(item => item.key === day.key).value, null);
    assert.equal(cleared.documents.find(item => item.key === "settings").value, null);
  } finally {
    await f.db.close();
  }
});

test("encrypted journal migration preserves numbering, scrubs legacy stores, and rejects stale overwrites", async () => {
  const f = await fixture();
  const date = "2026-11-08";
  const day = "day:" + date;
  const page = "journal:" + date + ":1";
  let keyId;
  const envelope = byte => ({ version: 1, keyId, sealed: Buffer.alloc(100, byte).toString("base64") });
  const marker = "private journal before migration";
  try {
    const original = f.put(day, { notes: "keep", diary: marker });
    const saved = await f.invoke("POST", original);
    assert.ok(saved.value.diaryStyle.bookPages[1].number);
    const other = await f.invoke("POST", f.put(day, { notes: "keep", diary: marker + " alternate" }));
    assert.equal(other.status, 200);
    const { accountJournalKeyService } = await import("../server/api/journal-account-key.mjs");
    const keys = accountJournalKeyService("fixture secret for the controlled database");
    const keyRequest = { action: "journal-account-key" };
    assert.equal((await f.invoke("POST", keyRequest)).status, 403);
    assert.equal((await f.invoke("POST", keyRequest, "one", keys)).status, 409);
    const issued = { vault: deviceVault() };
    const install = { action: "journal-install", expected: null, vault: issued.vault };
    assert.equal((await f.invoke("POST", install)).status, 200);
    assert.equal((await f.invoke("POST", install)).status, 409);
    assert.equal((await f.invoke("POST", { ...keyRequest, migrate: true }, "one", keys)).status, 409);
    keyId = issued.vault.keyId;
    assert.equal((await f.invoke("POST", f.put("journal-vault", issued.vault))).status, 400);
    assert.equal((await f.invoke("POST", f.put(page, envelope(4)))).error, "JOURNAL_MIGRATION_REQUIRED");
    const stale = f.put(day, { notes: "keep", diary: "old plaintext edit" }, other.value, other.revision);
    assert.equal((await f.invoke("POST", stale)).error, "JOURNAL_MIGRATION_REQUIRED");
    const legacy = await f.invoke("GET", { journalMigration: date });
    assert.equal(legacy.status, 200);
    assert.ok(legacy.archive?.id);
    const migration = { version: 1, action: "journal-migrate", day: date, generation: legacy.generation };
    const history = { ...migration, id: randomUUID(), archive: legacy.archive.id, pages: { 1: envelope(5) } };
    assert.equal((await f.invoke("POST", history)).status, 200);
    assert.equal((await f.invoke("POST", history)).status, 200);
    const current = await f.invoke("GET", { journalMigration: date });
    const migrate = { ...migration, id: randomUUID(), revision: current.revision, pages: { 1: envelope(7) } };
    assert.equal((await f.invoke("POST", migrate)).status, 200);
    assert.equal((await f.invoke("GET", { journalMigration: "1" })).date, null);
    for (const table of ["sync_documents", "sync_changes", "sync_recovery", "sync_receipts", "cycle_day_entries"]) {
      const { rows } = await f.db.query(`SELECT * FROM ${table} WHERE user_id=$1`, [f.uid]);
      assert.ok(!JSON.stringify(rows).includes(marker), table);
    }
    const oldReceipt = await f.invoke("POST", original);
    assert.equal(oldReceipt.value.diary, undefined);
    const snapshot = await f.invoke("GET", { snapshot: "1" });
    const entry = snapshot.documents.find(row => row.key === page);
    assert.equal(entry.value.number, saved.value.diaryStyle.bookPages[1].number);
    assert.equal(snapshot.documents.find(row => row.key === day).value.notes, "keep");
    const edited = await f.invoke("POST", f.put(page, envelope(9), entry.value, entry.revision));
    assert.equal(edited.value.number, entry.value.number);
    assert.equal((await f.invoke("POST", f.put(page, envelope(10), entry.value, entry.revision))).error, "ENTRY_CONFLICT");
    const unrelated = await f.invoke("POST", f.put("journal:" + date + ":2", envelope(11)));
    assert.notEqual(unrelated.value.number, entry.value.number);
    const page50 = await f.invoke("POST", f.put("journal:2026-11-08:50", envelope(11)));
    const page3 = await f.invoke("POST", f.put("journal:2026-11-09:3", envelope(12)));
    const secondPage50 = await f.invoke("POST", f.put("journal:2026-11-09:50", envelope(13)));
    assert.equal(page50.status, 200);
    assert.equal(page50.value.number, 50);
    assert.equal(page3.value.number, 3);
    assert.equal(secondPage50.value.number, 51);
    const reset = await f.invoke("POST", { version: 1, id: randomUUID(), action: "reset",
      generation: 0, baseRevision: secondPage50.revision, range: { scope: "all", mode: "cycle" } });
    assert.equal(reset.status, 200);
    assert.ok((await f.invoke("GET", { snapshot: "1" })).documents.find(row => row.key === page).value.sealed);
    const removed = await f.invoke("POST", f.put(page, null, edited.value, edited.revision, reset.generation));
    assert.equal(removed.status, 200);
    assert.equal(removed.value, null);
    const after = await f.invoke("GET", { snapshot: "1" });
    assert.equal(after.documents.find(row => row.key.startsWith("journal-history:")).value, null);
    assert.ok(after.documents.find(row => row.key === "journal:" + date + ":2").value.sealed);
  } finally { await f.db.close(); }
});

function deviceVault() {
  return { version: 1, scheme: "device-v2", keyId: randomUUID(), revision: randomUUID(),
    acknowledged: 1, acknowledgedAt: new Date().toISOString(), check: "d".repeat(80), kdf: "argon2id-64m-t3-p4", salt: "a".repeat(32),
    passwordBox: "b".repeat(80), wrapped: "c".repeat(80) };
}

test("migration is owner-scoped, resumable and rejects stale writes and server key lookup", async () => {
  const f = await fixture();
  try {
    const { accountJournalKeyService } = await import("../server/api/journal-account-key.mjs");
    const keys = accountJournalKeyService("migration test");
    const previous = keys.create(f.uid);
    const getKey = { action: "journal-account-key", migrate: true };
    await f.invoke("GET", { snapshot: "1" });
    await f.db.query("INSERT INTO sync_documents(user_id,key,value,revision) VALUES($1,'journal-vault',$2,0)",
      [f.uid, JSON.stringify(previous.vault)]);
    assert.equal((await f.invoke("POST", getKey, "one", keys)).key, previous.key);
    const name = "journal:2026-12-18:1";
    const old = { version: 1, keyId: previous.vault.keyId, sealed: "d".repeat(80) };
    const first = await f.invoke("POST", f.put(name, old));
    assert.equal(first.status, 200);
    const vault = { ...deviceVault(), previousBox: "f".repeat(80), previousId: previous.vault.keyId };
    const install = { action: "journal-install", expected: vault.previousId, vault };
    assert.equal((await f.invoke("POST", { ...install, vault: { ...vault, key: previous.key } })).status, 400);
    assert.equal((await f.invoke("POST", install)).status, 200);
    assert.equal((await f.invoke("POST", getKey, "one", keys)).status, 409);
    const next = { action: "journal-next", expected: vault.revision };
    const { item } = await f.invoke("POST", next);
    assert.equal(item.key, name);
    const reseal = { action: "journal-reseal", name, revision: Number(item.revision), expected: vault.revision,
      page: { ...old, keyId: vault.keyId } };
    assert.equal((await f.invoke("POST", reseal)).status, 200);
    assert.equal((await f.invoke("POST", reseal)).status, 409);
    assert.equal((await f.invoke("POST", next)).item, null);
    assert.equal((await f.invoke("POST", f.put(name, old, first.value, first.revision))).status, 409);
  } finally { await f.db.close(); }
});

test("clear all tracking preserves journal pages and closed pregnancy reports", async () => {
  const f = await fixture();
  try {
    const day = "2026-11-01";
    const historic = { reason: "test", decision: "keep", resolved: true,
      tests: [{ day: "2026-10-07", result: "negative" }] };
    const batch = { id: randomUUID(), version: 1, action: "batch", operations: [
      f.put("day:" + day, { kind: "menstrual", periodPosition: "start", diary: "Keep this page", notes: "Clear this note",
        mood: "calm", reflection: { pattern: "keep", action: "reflect", completed: [] } }),
      f.put("settings", { completed: true, cycleLength: 28, periodLength: 5, pregnancyReports: {
        "2026-10-07": historic,
        "2026-11-05": { reason: "test", decision: "keep", tests: [{ day: "2026-11-05", result: "positive" }] },
      } }),
    ] };
    assert.equal((await f.invoke("POST", batch)).status, 200);
    const view = await f.invoke("GET", {});
    assert.equal((await f.invoke("POST", { action: "reset", id: randomUUID(), version: 1, generation: 0,
      baseRevision: view.boundary, range: { scope: "all", mode: "tracking" } })).status, 200);
    const snapshot = await f.invoke("GET", { snapshot: "1" });
    const kept = snapshot.documents.find(doc => doc.key === "day:" + day).value;
    assert.equal(kept.diary, "Keep this page");
    for (const field of ["kind", "notes", "reflection", "mood"]) assert.equal(kept[field], undefined);
    assert.deepEqual(snapshot.documents.find(doc => doc.key === "settings").value.pregnancyReports, { "2026-10-07": historic });
  } finally {
    await f.db.close();
  }
});

test("legacy writes stop at the unified handoff and exports read in one snapshot", async () => {
  const f = await fixture();
  try {
    const queries = [];
    const db = { connect: async () => ({
      query(sql, params) { queries.push(sql); return f.db.query(sql, params); },
      release() {},
    }) };
    const { legacyCycleWrite } = await import("../server/api/legacy-cycle-write.mjs");
    const { handleCycleSync } = await import("../server/api/cycle-sync.mjs");
    const { exportAccountPage } = await import("../server/api/account-export.mjs");
    assert.ok(await legacyCycleWrite(db, "one", client => client.query(
      "INSERT INTO user_preferences(user_id,theme) VALUES($1,'grace')", [f.uid],
    )));
    assert.match(queries[1], /pg_advisory_xact_lock/);
    assert.match(queries[2], /sync_accounts/);
    assert.equal((await f.invoke("GET", {})).status, 200);
    assert.equal(await legacyCycleWrite(db, "one", () => assert.fail("legacy write after handoff")), null);
    assert.equal((await handleCycleSync(db, "one", "POST", {})).statusCode, 409);
    queries.length = 0;
    assert.equal((await exportAccountPage(db, "one")).status, 200);
    assert.equal(queries[0], "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    assert.equal(queries.at(-1), "COMMIT");
  } finally {
    await f.db.close();
  }
});
