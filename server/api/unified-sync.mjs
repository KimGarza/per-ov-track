import { lockAccountLifecycle } from "./account-deletion.mjs";
import { clearPregnancyCalendar } from "./pregnancy-calendar-reset.mjs";
import { updateDeviceVault } from "./journal-device-vault.mjs";
import { journalAddress, journalVault, migrateLegacyJournal,
  readLegacyJournal, readVault, splitLegacyJournal, writeEncryptedJournal } from './encrypted-journal.mjs';
import { validateDocument } from "./sync-validation.mjs";
export { validateDocument } from "./sync-validation.mjs";
import { comparableJournalDocument, numberJournalPages } from "./journal-pages.mjs";
import { backfillJournalPages, setNextJournalPage } from "./journal-numbering.mjs";
import { journalOnly, mergeDocument, normalizeDocument } from './sync-rules.mjs';
import { boundedPage } from './response-page.mjs';
import { scrubSyncReceipts } from './sync-receipt-cleanup.mjs';
import { createHash } from "node:crypto";
import { parseMonthReset, parseResetRange } from "./reset-range.mjs";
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
export async function handleUnifiedSync(db, sub, method, input, accountJournalKeys) {
  if (!object(input)) return json(400, { error: "Invalid sync request" });
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await lockAccountLifecycle(c, sub);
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
    const journalPage = journalAddress(input.key);
    if (state.journal_next_page == null) {
      await backfillJournalPages(c, uid, (key, value) => append(c, uid, key, value, generation));
      state = (await c.query("SELECT * FROM sync_accounts WHERE user_id=$1", [uid])).rows[0];
    }
    if (method === "POST" && ["journal-status", "journal-next", "journal-install", "journal-reseal"].includes(input.action)) {
      const response = await updateDeviceVault(c, uid, input,
        (name, value) => append(c, uid, name, value, generation));
      await c.query(response.status === 200 ? "COMMIT" : "ROLLBACK");
      return json(response.status, response.body);
    }
    if (input.action === "journal-account-key") {
      // Only the dedicated authenticated API route supplies the key service.
      if (method !== "POST" || !accountJournalKeys) {
        await c.query("ROLLBACK");
        return json(403, { error: "Journal key unavailable" });
      }
      const previous = await readVault(c, uid);
      // Only a legacy migration can request the old service-owned key.
      if (previous?.scheme !== "account-v1" || !input.migrate) {
        await c.query("ROLLBACK");
        return json(409, { error: "JOURNAL_UPDATE_REQUIRED" });
      }
      const key = accountJournalKeys.open(uid, previous);
      if (!key) throw new Error("Journal key could not be opened");
      await c.query("COMMIT");
      return json(200, { vault: previous, key });
    }
    if (method === "GET") {
      if (typeof input.journalMigration === "string" && input.journalMigration !== "1") {
        const existing = await readLegacyJournal(c, uid, input.journalMigration);
        await c.query("COMMIT");
        return existing ? json(200, { ...existing, generation }) : json(400, { error: "Invalid journal date" });
      }
      if (input.journalMigration === true || input.journalMigration === "1") {
        const { rows: [pending] } = await c.query(`
          SELECT key FROM sync_documents WHERE user_id=$1 AND key LIKE 'day:%' AND value ?| ARRAY['diary','diaryStyle']
          UNION SELECT key FROM sync_recovery WHERE user_id=$1 AND key LIKE 'day:%'
            AND (local_value ?| ARRAY['diary','diaryStyle'] OR remote_value ?| ARRAY['diary','diaryStyle'])
          ORDER BY key LIMIT 1`, [uid]);
        await c.query("COMMIT");
        return json(200, { date: pending?.key.slice(4) ?? null });
      }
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
    if (input.action === "journal-migrate") {
      const migrated = await migrateLegacyJournal(c, uid, input, generation,
        (key, value) => append(c, uid, key, value, generation));
      if (migrated.status !== 200) {
        await c.query("ROLLBACK");
        return json(migrated.status, { error: migrated.error ?? "Invalid encrypted journal migration" });
      }
      result = { migrated: true };
    } else if (input.action === "batch") {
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
      const pregnancy = input.range?.pregnancy;
      if (!ranges || !["all", "cycle", "tracking"].includes(mode) ||
          pregnancy !== undefined && (!["keep", "calendar"].includes(pregnancy) || mode === "all")) {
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
      const keepJournal = mode !== "all";
      const keepClosed = keepJournal;
      const clearCheckIn = mode === "tracking";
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
          "SELECT key,value FROM sync_documents WHERE user_id=$1 AND (key LIKE 'day:%' OR key LIKE 'journal:%' OR key LIKE 'journal-history:%' OR key='settings')",
          [uid],
        )
      ).rows;
      const cleared = docs.filter(({ key }) =>
        key.startsWith("day:") ? all || includesDate(key.slice(4))
          : key === "settings" ? all && !keepJournal
          : !keepJournal && (all || includesDate(journalAddress(key)?.day)),
      );
      const clearedKeys = cleared.map(({ key }) => key);
      if (clearedKeys.length) {
        await c.query(
          "UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=ANY($2::text[])",
          [uid, clearedKeys],
        );
        await scrubSyncReceipts(c, uid, clearedKeys);
        for (const { key, value } of cleared)
          await append(c, uid, key, keepJournal ? journalOnly(value, !clearCheckIn) : null, nextGeneration);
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
              ? `UPDATE cycle_day_entries SET kind=NULL,confirmed=true,flow=NULL,cervical_mucus=NULL${clearCheckIn ? ",mood=NULL,symptoms=NULL,notes=NULL,reflection=NULL" : ""} ${legacyRange}`
              : `DELETE FROM cycle_day_entries ${legacyRange}`,
            [uid, from, through],
          );
          await c.query(
            `DELETE FROM sync_recovery WHERE user_id=$1 AND key LIKE 'day:%' AND ($2::text IS NULL OR substring(key from 5) BETWEEN $2 AND $3)
              AND (NOT $4::boolean OR NOT (
                COALESCE(local_value ?| ARRAY['diary','diaryStyle'], false)
                OR COALESCE(remote_value ?| ARRAY['diary','diaryStyle'], false)))`,
            [uid, from, through, keepJournal],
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
          if (pregnancy !== undefined) {
            delete next.predictionRefresh;
            if (all) delete next.predictionExclusions;
            else if (next.predictionExclusions) {
              const shift = (day, offset) => new Date(Date.parse(day + "T12:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
              for (const { from, through } of ranges) next.predictionExclusions = next.predictionExclusions.flatMap(x =>
                x.from > through || x.through < from ? [x] : [
                  ...(x.from < from ? [{ ...x, through: shift(from, -1) }] : []),
                  ...(x.through > through ? [{ ...x, from: shift(through, 1) }] : []),
                ]);
            }
            if (pregnancy === "calendar") {
              try { clearPregnancyCalendar(next, ranges, new Date().toISOString().slice(0, 10)); }
              catch { await c.query("ROLLBACK"); return json(400, { error: "Too many cleared calendar ranges." }); }
            }
          } else if (all) {
            delete next.predictionExclusions; delete next.predictionRefresh; delete next.trackingPauses; delete next.pregnancyTests; delete next.pregnancyReports;
            if (keepClosed) {
              next.pregnancyReports = Object.fromEntries(Object.entries(saved.pregnancyReports ?? {}).filter(([, report]) => report.resolved));
              const closed = next.pregnancyReports;
              next.trackingPauses = (saved.trackingPauses ?? []).filter(pause =>
                pause.through && closed[pause.reportKey ?? pause.from]);
            }
            delete next.pregnant; delete next.postpartum; delete next.breastfeeding;
            if (next.pregnancyIntent === "pregnant") delete next.pregnancyIntent;
          } else {
            if (next.predictionExclusions) {
              const shift = (key, amount) => { const d = new Date(key + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + amount); return d.toISOString().slice(0, 10); };
              for (const r of ranges) next.predictionExclusions = next.predictionExclusions.flatMap(x => {
                if (x.from > r.through || x.through < r.from) return [x];
                return [...(x.from < r.from ? [{ ...x, through: shift(r.from, -1) }] : []),
                  ...(x.through > r.through ? [{ ...x, from: shift(r.through, 1) }] : [])];
              });
            }
            if (next.pregnancyTests) next.pregnancyTests = next.pregnancyTests.filter(t => !includesDate(t.day));
            if (next.pregnancyReports) next.pregnancyReports = Object.fromEntries(Object.entries(next.pregnancyReports)
              .filter(([day, report]) => keepClosed && report.resolved || !includesDate(day))
              .map(([day, report]) => {
                if (keepClosed && report.resolved) return [day, report];
                const tests = report.tests?.filter(t => !includesDate(t.day));
                const lateDays = report.lateDays?.filter(date => !includesDate(date));
                const expectedPeriodsByDay = report.expectedPeriodsByDay && Object.fromEntries(
                  Object.entries(report.expectedPeriodsByDay).filter(([date, expected]) => !includesDate(date) && !includesDate(expected)));
                const lastMenstrualStartsByDay = report.lastMenstrualStartsByDay && Object.fromEntries(
                  Object.entries(report.lastMenstrualStartsByDay).filter(([date, start]) =>
                    lateDays?.includes(date) && expectedPeriodsByDay?.[date] && !includesDate(start.day)));
                const statusEvents = report.statusEvents?.filter(event => !includesDate(event.day));
                return [day, { ...report, tests, lateDays, expectedPeriodsByDay, lastMenstrualStartsByDay, statusEvents,
                  ...(includesDate(report.expectedPeriod) ? { expectedPeriod: undefined } : {}) }];
              }));
            // Reconcile decisions after the reports and their tests have been
            // cleared. A surviving interval must not retain a deleted confirmation.
            if (next.trackingPauses) next.trackingPauses = next.trackingPauses.flatMap(p => {
              if (keepClosed && p.through && saved.pregnancyReports?.[p.reportKey ?? p.from]?.resolved) return [p];
              if (p.through && includesDate(p.through)) return [];
              const surviving = Object.entries(next.pregnancyReports ?? {})
                .filter(([day, report]) => day >= p.from && (!p.through || day <= p.through) && report.decision !== "keep")
                .sort(([a], [b]) => a.localeCompare(b));
              const wasRemoved = day => !!day && (includesDate(day) ||
                (!!saved.pregnancyReports?.[day] && !next.pregnancyReports?.[day]));
              const fromRemoved = wasRemoved(p.from);
              const reportRemoved = wasRemoved(p.reportKey);
              const confirmedOn = p.confirmedOn ?? (p.status === "pregnant" ? p.from : undefined);
              const confirmationRemoved = reportRemoved || wasRemoved(confirmedOn) || (saved.pregnancyReports?.[confirmedOn]?.decision === "pregnant" && next.pregnancyReports?.[confirmedOn]?.decision !== "pregnant");
              const remainingConfirmation = surviving.find(([, report]) => report.decision === "pregnant")?.[0];
              const earlierPending = surviving.find(([day, report]) =>
                (!confirmedOn || day < confirmedOn) && ["pause", "notYet", "unsure"].includes(report.decision))?.[0];
              const from = fromRemoved ? surviving[0]?.[0] : p.from;
              if (!from) return [];
              const cleaned = { ...p, from, tests: p.tests?.filter(t => !includesDate(t.day)),
                ...Object.fromEntries(["conception", "dueDate", "lastPeriod", "birthDate", "confirmedOn"].filter(k => p[k] && includesDate(p[k])).map(k => [k, undefined])) };
              if (p.status === "pregnant" && confirmationRemoved) {
                if (remainingConfirmation) return [{ ...cleaned, confirmedOn: remainingConfirmation }];
                // Retain a supported earlier pending decision, not pregnancy.
                if (earlierPending || (!fromRemoved && p.from < confirmedOn && !saved.pregnancyReports?.[p.from]))
                  return [{ ...cleaned, from: earlierPending ?? p.from, status: "pending", confirmedOn: undefined,
                    conception: undefined, dueDate: undefined, lastPeriod: undefined, frozenThrough: undefined, frozenSettings: undefined }];
                return [];
              }
              if (cleaned.confirmedOn && cleaned.confirmedOn < from) delete cleaned.confirmedOn;
              return [cleaned];
            });
            if (saved.trackingPauses?.some(p => !p.through)) {
              const active = next.trackingPauses?.find(p => !p.through);
              if (active?.status !== "pregnant") {
                delete next.pregnant;
                if (next.pregnancyIntent === "pregnant") delete next.pregnancyIntent;
              }
              if (active?.status !== "postpartum") {
                delete next.postpartum; delete next.breastfeeding;
              }
            }
            delete next.predictionRefresh;
          }
          if (!equal(saved, next)) {
            {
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
    } else if (journalPage && !journalPage.history) {
      const saved = await writeEncryptedJournal(c, uid, input, state,
        (key, value) => append(c, uid, key, value, generation));
      if (saved.status !== 200) {
        await c.query("ROLLBACK");
        return json(saved.status, { error: saved.error ?? "Invalid encrypted journal page", remote: saved.remote });
      }
      result = saved.result;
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
      const protectedDay = key.startsWith("day:") && await readVault(c, uid);
      const plaintext = protectedDay && remote.value ? {
        ...(remote.value.diary !== undefined && { diary: remote.value.diary }),
        ...(remote.value.diaryStyle !== undefined && { diaryStyle: remote.value.diaryStyle }),
      } : {};
      if (protectedDay && value && ("diary" in value || "diaryStyle" in value)) {
        // Old clients can still use cycle tracking, but cannot replay a raw journal edit.
        if (!equal(value.diary, remote.value?.diary) || !equal(value.diaryStyle, remote.value?.diaryStyle)) {
          await c.query("ROLLBACK");
          return json(409, { error: "JOURNAL_MIGRATION_REQUIRED" });
        }
        value = splitLegacyJournal(value);
      }
      const comparison = doc => comparableJournalDocument(normalizeDocument(key,
        protectedDay ? splitLegacyJournal(doc) : doc));
      if (value && remote.value) {
        const rich =
          (key === "settings" &&
            remote.value.profileVersion === 2 &&
            value.profileVersion !== 2) ||
          (key.startsWith("day:") &&
            remote.value.bleedingType &&
            value.kind === remote.value.kind &&
            !value.bleedingType);
        if (rich) value = { ...(protectedDay ? splitLegacyJournal(remote.value) : remote.value), ...value };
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
            comparison(original.value),
            comparison(base),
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
            : mergeDocument(protectedDay ? splitLegacyJournal(base) : base, value,
                protectedDay ? splitLegacyJournal(remote.value) : remote.value, key, true);
      const activeReports = doc => Object.values(doc?.pregnancyReports ?? {}).filter(report => !report.resolved).length;
      const competingReports = key === "settings" && activeReports(merged.value) > Math.max(1, activeReports(value), activeReports(remote.value));
      if ((merged.pregnancyConflict || competingReports || (key === "settings" && !validateDocument(key, merged.value))) && input.pregnancyMergeVersion === 1) {
        await c.query("ROLLBACK");
        return json(409, { error: "PREGNANCY_REPORT_CONFLICT", remote: { key, value: remote.value, revision: Number(remote.revision) } });
      }
      // Last submitted explicit save applies changed fields; retain both alternatives privately.
      if (!validateDocument(key, merged.value))
        merged = { value: normalizeDocument(key, value), archived: true };
      if (!validateDocument(key, merged.value)) {
        await c.query("ROLLBACK");
        return json(400, { error: "Invalid merged document" });
      }
      if (Object.keys(plaintext).length) merged.value = { ...merged.value, ...plaintext };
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
      if (key.startsWith("day:")) {
        const setting = (await c.query("SELECT value FROM sync_documents WHERE user_id=$1 AND key='settings'", [uid])).rows[0]?.value;
        if (setting) {
          const next = { ...setting }, day = key.slice(4);
          if (setting.lastPeriodStart === day && remote.value?.kind === "menstrual" && (merged.value?.kind !== "menstrual" || merged.value.periodPosition !== "start")) {
            delete next.lastPeriodStart; delete next.lastPeriodApproximate;
          }
          if (setting.lastOvulation === day && remote.value?.kind === "ovulation" && merged.value?.kind !== "ovulation") delete next.lastOvulation;
          if (!equal(setting, next)) await append(c, uid, "settings", next, generation);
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
