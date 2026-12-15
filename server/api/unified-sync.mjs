import { diaryFonts, validJournalMarks } from "./journal-marks.mjs";
import { comparableJournalDocument, numberJournalPages, validBookPages } from "./journal-pages.mjs";
import { backfillJournalPages, setNextJournalPage } from "./journal-numbering.mjs";
import { journalLimits, journalOnly, mergeDocument, normalizeDocument } from './sync-rules.mjs';
import { boundedPage } from './response-page.mjs';
import { scrubSyncReceipts } from './sync-receipt-cleanup.mjs';
import { createHash } from "node:crypto";
import { isCalendarDate as date, parseMonthReset, parseResetRange } from "./reset-range.mjs";
const json = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const canonical = (v) =>
  v === null || typeof v !== "object"
    ? v
    : Array.isArray(v)
      ? v.map(canonical)
      : Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        );
const equal = (a, b) =>
  JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));
function validDiaryFormatting(style) {
  return object(style) &&
    diaryFonts.includes(style.font) &&
    ["text", "rose", "olive"].includes(style.ink) &&
    ["none", "rose", "sage"].includes(style.highlight);
}
const diaryMetadataKeys = ["dated", "titleFonts", "entryFonts"];
function validDiaryMetadata(page, title, entry) {
  return (page.dated === undefined || page.dated === true) &&
    validJournalMarks(page.titleFonts, typeof title === "string" ? title.length : 0) &&
    validJournalMarks(page.entryFonts, typeof entry === "string" ? entry.length : 0);
}
function validDiaryStyle(style, diary) {
  return validDiaryFormatting(style) &&
    Object.keys(style).every(key => ["font", "ink", "highlight", "title", "pages", "bookPages", ...diaryMetadataKeys].includes(key)) &&
    validBookPages(style.bookPages) &&
    validDiaryMetadata(style, style.title, diary) &&
    (style.title === undefined || (typeof style.title === "string" && style.title.length <= journalLimits.titleLength)) &&
    (style.pages === undefined || (
      object(style.pages) &&
      JSON.stringify(style.pages).length <= journalLimits.extraJsonLength &&
      Object.entries(style.pages).every(([number, page]) =>
        /^[1-9]\d?$/.test(number) && Number(number) >= 2 && Number(number) <= journalLimits.lastPage &&
        object(page) && Object.keys(page).every(key => ["title", "entry", "style", ...diaryMetadataKeys].includes(key)) &&
        (page.style === undefined || (validDiaryFormatting(page.style) && Object.keys(page.style).length === 3)) &&
        validDiaryMetadata(page, page.title, page.entry) &&
        typeof page.title === "string" && page.title.length <= journalLimits.titleLength &&
        typeof page.entry === "string" && page.entry.length <= journalLimits.pageLength
      )
    ));
}
export function validateDocument(key, v) {
  if (v === null) return key.startsWith("day:");
  if (!object(v) || JSON.stringify(v).length > 60000) return false;
  if (key.startsWith("day:")) {
    const d = key.slice(4);
    const latest = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    return (
      date(d) &&
      d <= latest &&
      Object.keys(v).every((k) =>
        [
          "date",
          "kind",
          "confirmed",
          "flow",
          "bleedingType",
          "otherObservation",
          "otherBleeding",
          "otherDischarge",
          "periodPosition",
          "periodStart",
          "unexpected",
          "mucus",
          "mood",
          "symptoms",
          "notes",
          "diary",
          "diaryStyle",
          "reflection",
          "deleted",
        ].includes(k),
      ) &&
      (v.date == null || v.date === d) &&
      (v.otherObservation == null || (v.kind == null && ["spotting", "unknown bleeding", "discharge", "unsure", "sticky discharge", "creamy discharge", "watery discharge", "stretchy discharge"].includes(v.otherObservation))) &&
      (v.otherBleeding == null || (v.kind == null && [1, 2, 3, 4].includes(v.otherBleeding))) &&
      (v.otherDischarge == null || (v.kind == null && ["discharge", "sticky discharge", "creamy discharge", "watery discharge", "stretchy discharge"].includes(v.otherDischarge))) &&
      (v.flow == null || v.kind === "menstrual") &&
      (v.mucus == null || v.kind === "ovulation") &&
      (["bleedingType", "periodPosition", "periodStart", "unexpected"].every(
        (k) => v[k] == null,
      ) ||
        v.kind === "menstrual") &&
      [undefined, null, "period", "spotting", "other", "unsure"].includes(
        v.bleedingType,
      ) &&
      [undefined, null, "start", "ongoing", "end", "unknown"].includes(
        v.periodPosition,
      ) &&
      (v.periodStart == null || (date(v.periodStart) && v.periodStart <= d)) &&
      (v.unexpected == null || typeof v.unexpected === "boolean") &&
      (v.periodPosition !== "start" ||
        (v.kind === "menstrual" &&
          [undefined, null, "period"].includes(v.bleedingType) &&
          v.flow !== "spotting")) &&
      [undefined, null, "menstrual", "ovulation"].includes(v.kind) &&
      [undefined, null, "spotting", "light", "normal", "heavy"].includes(
        v.flow,
      ) &&
      [
        undefined,
        null,
        "dry",
        "sticky",
        "creamy",
        "watery",
        "stretchy",
      ].includes(v.mucus) &&
      (v.confirmed == null || typeof v.confirmed === "boolean") &&
      (v.diaryStyle == null || validDiaryStyle(v.diaryStyle, v.diary)) &&
      (v.reflection == null ||
        (object(v.reflection) &&
          Object.keys(v.reflection).every((k) =>
            ["pattern", "action", "completed"].includes(k),
          ) &&
          typeof v.reflection.pattern === "string" &&
          v.reflection.pattern.length <= 2000 &&
          typeof v.reflection.action === "string" &&
          v.reflection.action.length <= 2000 &&
          Array.isArray(v.reflection.completed) &&
          v.reflection.completed.length <= 20 &&
          v.reflection.completed.every(
            (k) => typeof k === "string" && k.length <= 100,
          ))) &&
      ["mood", "symptoms", "notes", "diary"].every(
        (k) =>
          v[k] == null ||
          (typeof v[k] === "string" &&
            v[k].length <= (k === "diary" ? 20000 : k === "mood" ? 200 : 5000)),
      )
    );
  }
  if (key === "theme")
    return (
      Object.keys(v).length === 1 &&
      ["grace", "petal", "burgundy", "sanctuary"].includes(v.name)
    );
  if (key === "avatar")
    return (
      Object.keys(v).length === 1 &&
      ["flower", "dove", "heart", "cross", "sun", "leaf"].includes(v.id)
    );
  if (key === "settings")
    return (
      Object.keys(v).every((k) =>
        [
          "completed",
          "lastPeriodStart",
          "lastOvulation",
          "pregnancyIntent",
          "cycleLength",
          "periodLength",
          "ovulationDay",
          "predictionStart",
          "useCustomLengths",
          "predictionsEnabled",
          "profileVersion",
          "questionnaireStatus",
          "questionnaireStep",
          "noticeDismissed",
          "regularity",
          "typicalFlow",
          "cycleLengthKnown",
          "periodLengthKnown",
          "contraception",
          "contraceptiveMethod",
          "pregnant",
          "postpartum",
          "breastfeeding",
          "trackingGoal",
          "lastPeriodApproximate",
        ].includes(k),
      ) &&
      Number.isInteger(v.cycleLength) &&
      v.cycleLength >= 15 &&
      v.cycleLength <= 90 &&
      Number.isInteger(v.periodLength) &&
      v.periodLength >= 1 &&
      v.periodLength <= 20 &&
      v.periodLength < v.cycleLength &&
      ["lastPeriodStart", "lastOvulation", "predictionStart"].every(
        (k) => v[k] == null || date(v[k]),
      ) &&
      [
        undefined,
        null,
        "trying",
        "struggling",
        "no",
        "pregnant",
        "unsure",
      ].includes(v.pregnancyIntent) &&
      [undefined, null, 2].includes(v.profileVersion) &&
      [undefined, null, "partial", "skipped", "completed"].includes(
        v.questionnaireStatus,
      ) &&
      (v.questionnaireStep == null ||
        (Number.isInteger(v.questionnaireStep) &&
          v.questionnaireStep >= 0 &&
          v.questionnaireStep <= 3)) &&
      [undefined, null, "regular", "variable", "unknown"].includes(
        v.regularity,
      ) &&
      [
        undefined,
        null,
        "light",
        "normal",
        "heavy",
        "varies",
        "unknown",
      ].includes(v.typicalFlow) &&
      [
        undefined,
        null,
        "none",
        "hormonal",
        "nonhormonal",
        "stopped",
        "unknown",
      ].includes(v.contraception) &&
      [undefined, null, "understand", "symptoms", "conceive", "other"].includes(
        v.trackingGoal,
      ) &&
      (v.contraceptiveMethod == null ||
        (typeof v.contraceptiveMethod === "string" &&
          v.contraceptiveMethod.length <= 100)) &&
      [
        "completed",
        "useCustomLengths",
        "predictionsEnabled",
        "noticeDismissed",
        "cycleLengthKnown",
        "periodLengthKnown",
        "pregnant",
        "postpartum",
        "breastfeeding",
        "lastPeriodApproximate",
      ].every((k) => v[k] == null || typeof v[k] === "boolean") &&
      (v.ovulationDay == null ||
        (Number.isInteger(v.ovulationDay) &&
          v.ovulationDay > v.periodLength &&
          v.ovulationDay <= v.cycleLength))
    );
  return false;
}
// Coupled settings and delete-vs-edit are indivisible; other independent fields merge.
export function reconcile(base, local, remote, key) {
  return mergeDocument(base, local, remote, key);
}
async function archive(c, uid, key, operationId, local, remote) {
  await c.query(
    "INSERT INTO sync_recovery(user_id,operation_id,key,local_value,remote_value) VALUES($1,$2,$3,$4::jsonb,$5::jsonb) ON CONFLICT DO NOTHING",
    [uid, operationId, key, JSON.stringify(local), JSON.stringify(remote)],
  );
}
async function append(c, uid, key, value, generation) {
  const s = await c.query(
    "UPDATE sync_accounts SET revision=revision+1 WHERE user_id=$1 RETURNING revision",
    [uid],
  );
  const revision = Number(s.rows[0].revision);
  await c.query(
    "INSERT INTO sync_documents(user_id,key,value,revision) VALUES($1,$2,$3::jsonb,$4) ON CONFLICT(user_id,key) DO UPDATE SET value=EXCLUDED.value,revision=EXCLUDED.revision",
    [uid, key, JSON.stringify(value), revision],
  );
  await c.query(
    "INSERT INTO sync_changes(user_id,revision,key,value,generation) VALUES($1,$2,$3,$4::jsonb,$5)",
    [uid, revision, key, JSON.stringify(value), generation],
  );
  return { key, value, revision };
}
async function initialize(c, uid) {
  const inserted = await c.query(
    "INSERT INTO sync_accounts(user_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING user_id",
    [uid],
  );
  await c.query(
    "SELECT user_id FROM sync_accounts WHERE user_id=$1 FOR UPDATE",
    [uid],
  );
  if (!inserted.rows.length) return;
  const days = await c.query(
    "SELECT to_char(entry_date,'YYYY-MM-DD') AS date,kind,confirmed,flow,cervical_mucus AS mucus,mood,symptoms,notes,diary,diary_style AS \"diaryStyle\",reflection,deleted_at FROM cycle_day_entries WHERE user_id=$1",
    [uid],
  );
  for (const d of days.rows) {
    const deleted = d.deleted_at;
    delete d.deleted_at;
    await append(c, uid, "day:" + d.date, deleted ? null : d, 0);
  }
  const p = await c.query("SELECT * FROM cycle_profiles WHERE user_id=$1", [
    uid,
  ]);
  if (p.rows[0]) {
    const v = p.rows[0];
    const d = (x) => (x ? new Date(x).toISOString().slice(0, 10) : undefined);
    await append(
      c,
      uid,
      "settings",
      {
        completed: !!v.onboarding_completed_at,
        lastPeriodStart: d(v.last_period_start),
        lastOvulation: d(v.last_ovulation_date),
        pregnancyIntent: v.pregnancy_intent,
        cycleLength: v.cycle_length_days,
        periodLength: v.period_length_days,
        ovulationDay: v.ovulation_day,
        predictionStart: d(v.prediction_start),
        useCustomLengths: v.use_custom_lengths,
        predictionsEnabled: v.predictions_enabled,
      },
      0,
    );
  }
  const pref = (
    await c.query("SELECT theme FROM user_preferences WHERE user_id=$1", [uid])
  ).rows[0];
  if (pref) await append(c, uid, "theme", { name: pref.theme }, 0);
  const account = (await c.query("SELECT avatar FROM users WHERE id=$1", [uid]))
    .rows[0];
  if (account?.avatar)
    await append(c, uid, "avatar", { id: account.avatar }, 0);
}
export async function handleUnifiedSync(db, sub, method, input) {
  if (!object(input)) return json(400, { error: "Invalid sync request" });
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const u = await c.query("SELECT id FROM users WHERE cognito_sub=$1", [sub]);
    if (!u.rows.length) {
      await c.query("ROLLBACK");
      return json(404, { error: "Account unavailable" });
    }
    const uid = u.rows[0].id;
    await initialize(c, uid);
    let state = (
      await c.query("SELECT * FROM sync_accounts WHERE user_id=$1", [uid])
    ).rows[0];
    const generation = Number(state.generation);
    if (state.journal_next_page == null) {
      await backfillJournalPages(c, uid, (key, value) => append(c, uid, key, value, generation));
      state = (await c.query("SELECT * FROM sync_accounts WHERE user_id=$1", [uid])).rows[0];
    }
    if (method === "GET") {
      if (input.snapshot === "1") {
        const after = typeof input.after === "string" ? input.after : "";
        const boundary = Number(input.boundary ?? state.revision);
        if (
          !Number.isSafeInteger(boundary) ||
          boundary < 0 ||
          boundary > Number(state.revision)
        ) {
          await c.query("ROLLBACK");
          return json(400, { error: "Invalid snapshot boundary" });
        }
        const rows = (
          await c.query(
            "SELECT key,value,revision FROM sync_documents WHERE user_id=$1 AND key>$2 ORDER BY key LIMIT 201",
            [uid, after],
          )
        ).rows;
        const { items: documents, more } = boundedPage(
          rows.map((row) => ({ ...row, revision: Number(row.revision) })),
        );
        await c.query("COMMIT");
        return json(200, {
          documents,
          boundary,
          after: documents.at(-1)?.key ?? after,
          more,
        });
      }
      if (Number(input.cursor ?? 0) < Number(state.floor_revision)) {
        await c.query("ROLLBACK");
        return json(410, { error: "SNAPSHOT_REQUIRED" });
      }

      const cursor = Number(input.cursor ?? 0),
        boundary = Number(input.boundary ?? state.revision),
        sinceGeneration = Number(input.generation ?? 0);
      if (
        !Number.isSafeInteger(cursor) ||
        cursor < 0 ||
        !Number.isSafeInteger(boundary) ||
        boundary < cursor ||
        boundary > Number(state.revision) ||
        !Number.isSafeInteger(sinceGeneration) ||
        sinceGeneration < 0 ||
        sinceGeneration > generation
      ) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid cursor" });
      }
      const rows = (
        await c.query(
          "SELECT revision,key,value,generation FROM sync_changes WHERE user_id=$1 AND revision>$2 AND revision<=$3 ORDER BY revision LIMIT 201",
          [uid, cursor, boundary],
        )
      ).rows;
      const { items: changes, more } = boundedPage(rows.map((row) => ({
        ...row,
        revision: Number(row.revision),
        generation: Number(row.generation),
      })));
      const resets = (
        await c.query(
          'SELECT generation,revision,from_date AS "from",through_date AS "through",mode FROM sync_resets WHERE user_id=$1 AND generation>$2 ORDER BY generation',
          [uid, sinceGeneration],
        )
      ).rows;
      await c.query("COMMIT");
      return json(200, {
        changes,
        resets,
        generation,
        boundary,
        cursor: more ? changes.at(-1).revision : boundary,
        more,
      });
    }
    const id = input.id;
    if (
      typeof id !== "string" ||
      !/^[a-zA-Z0-9-]{16,80}$/.test(id) ||
      input.version !== 1
    ) {
      await c.query("ROLLBACK");
      return json(400, { error: "Invalid operation" });
    }
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(canonical(input)))
      .digest("hex");
    const receipt = (
      await c.query(
        "SELECT fingerprint,result FROM sync_receipts WHERE user_id=$1 AND operation_id=$2",
        [uid, id],
      )
    ).rows[0];
    if (receipt) {
      await c.query("COMMIT");
      return equal(receipt.fingerprint, fingerprint)
        ? json(200, receipt.result)
        : json(409, { error: "OPERATION_ID_REUSED" });
    }
    let result;
    if (input.action === "batch") {
      if (
        !Array.isArray(input.operations) ||
        !input.operations.length ||
        input.operations.length > 400 ||
        input.operations.some((x) => !object(x) || x.action || x.id === id)
      ) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid batch" });
      }
      const adapter = {
        connect: async () => ({
          query: async (sql, params) =>
            ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)
              ? { rows: [] }
              : c.query(sql, params),
          release() {},
        }),
      };
      const results = [];
      for (const operation of input.operations) {
        const reply = await handleUnifiedSync(adapter, sub, "POST", operation);
        if (reply.statusCode !== 200) {
          await c.query("ROLLBACK");
          return reply;
        }
        results.push(JSON.parse(reply.body));
      }
      result = { batch: true, results };
    } else if (input.action === "reset") {
      const range = parseResetRange(input.range);
      const ranges = input.range?.scope === "months" ? parseMonthReset(input.range) : range && [range];
      const mode = input.range?.mode ?? "all";
      if (!ranges || !["all", "cycle"].includes(mode)) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid range" });
      }
      if (
        input.generation !== generation ||
        input.baseRevision !== Number(state.revision)
      ) {
        await c.query("ROLLBACK");
        return json(409, { error: "RESET_REVIEW_REQUIRED" });
      }
      const all = range?.scope === "all";
      const keepJournal = mode === "cycle";
      const includesDate = (day) => typeof day === "string" &&
        ranges.some(({ from, through }) => day >= from && day <= through);
      const nextGeneration = generation + ranges.length;
      await c.query("UPDATE sync_accounts SET generation=$2 WHERE user_id=$1", [
        uid,
        nextGeneration,
      ]);
      for (const [index, { from, through }] of ranges.entries())
        await c.query(
          "INSERT INTO sync_resets(user_id,generation,from_date,through_date,revision,mode) VALUES($1,$2,$3,$4,$5,$6)",
          [uid, generation + index + 1, from, through, Number(state.revision) + 1, mode],
        );
      const docs = (
        await c.query(
          "SELECT key,value FROM sync_documents WHERE user_id=$1 AND (key LIKE 'day:%' OR key='settings')",
          [uid],
        )
      ).rows;
      const cleared = docs.filter(({ key }) =>
        key.startsWith("day:") ? all || includesDate(key.slice(4)) : all && !keepJournal,
      );
      const clearedKeys = cleared.map(({ key }) => key);
      if (clearedKeys.length) {
        await c.query(
          "UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=ANY($2::text[])",
          [uid, clearedKeys],
        );
        await scrubSyncReceipts(c, uid, clearedKeys);
        for (const { key, value } of cleared)
          await append(c, uid, key, keepJournal ? journalOnly(value) : null, nextGeneration);
      }
      // Retire legacy caches too. Old clients cannot write after unified initialization.
      if (all && !keepJournal) {
        await c.query("DELETE FROM cycle_day_entries WHERE user_id=$1", [uid]);
        await c.query("DELETE FROM cycle_profiles WHERE user_id=$1", [uid]);
        await c.query(
          "DELETE FROM sync_recovery WHERE user_id=$1 AND (key LIKE 'day:%' OR key='settings')",
          [uid],
        );
      } else {
        for (const { from, through } of ranges) {
          const legacyRange = "WHERE user_id=$1 AND ($2::date IS NULL OR entry_date BETWEEN $2::date AND $3::date)";
          await c.query(
            keepJournal
              ? `UPDATE cycle_day_entries SET kind=NULL,confirmed=true,flow=NULL,cervical_mucus=NULL ${legacyRange}`
              : `DELETE FROM cycle_day_entries ${legacyRange}`,
            [uid, from, through],
          );
          await c.query(
            "DELETE FROM sync_recovery WHERE user_id=$1 AND key LIKE 'day:%' AND ($2::text IS NULL OR substring(key from 5) BETWEEN $2 AND $3)",
            [uid, from, through],
          );
        }
        const saved = (
          await c.query(
            "SELECT value FROM sync_documents WHERE user_id=$1 AND key='settings'",
            [uid],
          )
        ).rows[0]?.value;
        if (saved) {
          const next = { ...saved };
          for (const key of ["lastPeriodStart", "lastOvulation", "predictionStart"])
            if (all || includesDate(next[key])) delete next[key];
          if (!next.lastPeriodStart) delete next.lastPeriodApproximate;
          if (!equal(saved, next)) {
            if (keepJournal) {
              await c.query("UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key='settings'", [uid]);
              await scrubSyncReceipts(c, uid, ["settings"]);
              await c.query("DELETE FROM sync_recovery WHERE user_id=$1 AND key='settings'", [uid]);
              for (const { from, through } of ranges) {
                await c.query(
                  `UPDATE cycle_profiles SET
                     last_period_start=CASE WHEN $2::date IS NULL OR last_period_start BETWEEN $2 AND $3 THEN NULL ELSE last_period_start END,
                     last_ovulation_date=CASE WHEN $2::date IS NULL OR last_ovulation_date BETWEEN $2 AND $3 THEN NULL ELSE last_ovulation_date END,
                     prediction_start=CASE WHEN $2::date IS NULL OR prediction_start BETWEEN $2 AND $3 THEN NULL ELSE prediction_start END
                   WHERE user_id=$1`,
                  [uid, from, through],
                );
              }
            }
            await append(c, uid, "settings", next, nextGeneration);
          }
        }
      }
      result = { reset: true, generation: nextGeneration };
    } else {
      const { key, base, baseRevision } = input;
      let value = input.value;
      if (
        typeof key !== "string" ||
        !validateDocument(key, value) ||
        !Number.isSafeInteger(baseRevision) ||
        baseRevision < 0 ||
        !Number.isSafeInteger(input.generation) ||
        input.generation < 0 ||
        input.generation > generation
      ) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid document" });
      }
      if (
        (key.startsWith("day:") || key === "settings") &&
        input.generation !== generation
      ) {
        await c.query("ROLLBACK");
        return json(409, { error: "RESET_GENERATION_CHANGED" });
      }
      const remote = (
        await c.query(
          "SELECT value,revision FROM sync_documents WHERE user_id=$1 AND key=$2",
          [uid, key],
        )
      ).rows[0] ?? { value: null, revision: 0 };
      if (value && remote.value) {
        const rich =
          (key === "settings" &&
            remote.value.profileVersion === 2 &&
            value.profileVersion !== 2) ||
          (key.startsWith("day:") &&
            remote.value.bleedingType &&
            value.kind === remote.value.kind &&
            !value.bleedingType);
        if (rich) value = { ...remote.value, ...value };
      }
      if (baseRevision > 0) {
        const original = (
          await c.query(
            "SELECT value FROM sync_changes WHERE user_id=$1 AND revision=$2 AND key=$3 UNION ALL SELECT value FROM sync_documents WHERE user_id=$1 AND revision=$2 AND key=$3",
            [uid, baseRevision, key],
          )
        ).rows[0];
        if (
          original &&
          original.value !== null &&
          !equal(
            comparableJournalDocument(normalizeDocument(key, original.value)),
            comparableJournalDocument(normalizeDocument(key, base)),
          )
        ) {
          await c.query("ROLLBACK");
          return json(409, {
            error: "ENTRY_CONFLICT",
            remote: {
              key,
              value: remote.value,
              revision: Number(remote.revision),
            },
          });
        }
      } else if (base != null) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid base" });
      }
      let merged =
        input.origin === "migration" && remote.value
          ? {
              value: remote.value,
              archived: !equal(
                normalizeDocument(key, value),
                normalizeDocument(key, remote.value),
              ),
            }
          : Number(remote.revision) === baseRevision
            ? { value: normalizeDocument(key, value) }
            : mergeDocument(base, value, remote.value, key, true);
      // Last submitted explicit save applies changed fields; retain both alternatives privately.
      if (!validateDocument(key, merged.value))
        merged = { value: normalizeDocument(key, value), archived: true };
      if (!validateDocument(key, merged.value)) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid merged document" });
      }
      if (key.startsWith("day:") && merged.value) {
        const firstAvailable = Number(state.journal_next_page);
        let next = firstAvailable;
        merged.value = numberJournalPages(merged.value, remote.value, () => next++, equal, new Date().toISOString());
        if (next !== firstAvailable) await setNextJournalPage(c, uid, next);
      }
      if (merged.archived) await archive(c, uid, key, id, value, remote.value);
      if (merged.value === null) {
        await c.query("DELETE FROM sync_recovery WHERE user_id=$1 AND key=$2", [
          uid,
          key,
        ]);
        await c.query(
          "UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=$2",
          [uid, key],
        );
        await scrubSyncReceipts(c, uid, [key]);
      }
      if (
        key.startsWith("day:") &&
        (merged.value === null ||
          merged.value.kind !== "menstrual" ||
          merged.value.periodPosition !== "start")
      ) {
        const setting = (
          await c.query(
            "SELECT value FROM sync_documents WHERE user_id=$1 AND key='settings'",
            [uid],
          )
        ).rows[0]?.value;
        if (setting?.lastPeriodStart === key.slice(4)) {
          const next = { ...setting };
          delete next.lastPeriodStart;
          await append(c, uid, "settings", next, generation);
        }
      }
      result = await append(c, uid, key, merged.value, generation);
    }
    await c.query(
      "INSERT INTO sync_receipts(user_id,operation_id,fingerprint,result) VALUES($1,$2,$3,$4::jsonb)",
      [uid, id, fingerprint, JSON.stringify(result)],
    );
    await c.query("COMMIT");
    return json(200, result);
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    console.error("Unified sync unavailable", {
      code: e.code,
      name: e.name,
      operationId: typeof input?.id === "string" ? input.id : undefined,
      stage: method,
      stack: e.stack?.split("\n").slice(1, 8).join("\n"),
    });
    return json(503, { error: "Synchronization unavailable" });
  } finally {
    c.release();
  }
}
