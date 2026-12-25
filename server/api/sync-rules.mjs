import { mergePregnancyReport } from "./merge-pregnancy-entries.mjs";
import { hasJournal, mergeDiaryStyle } from "./journal-pages.mjs";
export { hasJournal, journalLimits } from "./journal-pages.mjs";

export function journalOnly(value, keepCheckIn = true) {
  if (!value) return null;
  const { mood, symptoms, notes, diary, diaryStyle, reflection } = value;
  const journal = Object.fromEntries(
    Object.entries({ ...(keepCheckIn ? { mood, symptoms, notes, reflection } : {}), diary, ...(hasJournal(diary, diaryStyle) ? { diaryStyle } : {}) })
      .filter(([, field]) => field !== undefined && field !== null && field !== ""),
  );
  return Object.keys(journal).length ? journal : null;
}

// Shared semantic comparison. No platform dependencies and no user-facing conflict workflow.
export const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, canonical(x)]),
        )
      : v;
export const equal = (a, b) =>
  JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));
export function normalizeDocument(key, input) {
  if (!input) return null;
  const v = Object.fromEntries(
    Object.entries(input).filter(([, x]) => x != null),
  );
  if (key === "settings") {
    Object.assign(v, {
      completed: v.completed ?? false,
      cycleLength: v.cycleLength ?? 28,
      periodLength: v.periodLength ?? 5,
      useCustomLengths: v.useCustomLengths ?? false,
      predictionsEnabled: v.predictionsEnabled ?? true,
    });
    // Protocol/UI bookkeeping is not a clinical difference.
    delete v.predictionStart;
  }
  if (key.startsWith("day:")) {
    delete v.date;
    delete v.deleted;
    if (v.kind) v.confirmed = v.confirmed ?? true;
    if (v.kind === "menstrual") {
      v.bleedingType =
        v.bleedingType ?? (v.flow === "spotting" ? "spotting" : "period");
      v.unexpected = v.unexpected ?? false;
    }
  }
  return canonical(v);
}
export function mergeDocument(base, local, remote, key, automatic = false) {
  const l = normalizeDocument(key, local),
    r = normalizeDocument(key, remote);
  const sharedNewJournalDay = key.startsWith("day:") && l && r &&
    (hasJournal(l.diary, l.diaryStyle) || hasJournal(r.diary, r.diaryStyle));
  const b = normalizeDocument(key, base) ?? (sharedNewJournalDay ? {} : null);
  if (equal(l, r) || equal(b, l)) return { value: r };
  if (equal(b, r)) return { value: l };
  if (!b || !l || !r)
    return automatic
      ? { value: !r && b ? null : l, archived: !(!r && b) }
      : { conflict: true, value: undefined };
  const value = { ...r };
  let conflict = false;
  let pregnancyConflict = false;
  const metadata = new Set([
    "profileVersion",
    "questionnaireStatus",
    "questionnaireStep",
    "noticeDismissed",
    "completed",
  ]);
  for (const k of new Set([...Object.keys(b), ...Object.keys(l)])) {
    if (equal(b[k], l[k])) continue;
    if (key === "settings" && k === "pregnancyReports") {
      const old = b[k] ?? {}, local = l[k] ?? {}, remote = r[k] ?? {};
      const reports = { ...remote };
      for (const date of new Set([...Object.keys(old), ...Object.keys(local)])) {
        if (equal(old[date], local[date])) continue;
        if (!equal(old[date], remote[date]) && !equal(local[date], remote[date])) {
          const mergedReport = mergePregnancyReport(old[date], local[date], remote[date], equal);
          if (mergedReport) { reports[date] = mergedReport; continue; }
          conflict = true;
          pregnancyConflict = true;
        }
        if (date in local) reports[date] = local[date];
        else delete reports[date];
      }
      value[k] = reports;
      continue;
    }
    if (k === "diaryStyle" && key.startsWith("day:")) {
      const diary = mergeDiaryStyle(b[k], l[k], r[k], equal);
      conflict ||= diary.conflict;
      if (diary.style) value[k] = diary.style;
      else delete value[k];
      continue;
    }
    if (!equal(b[k], r[k]) && !equal(l[k], r[k]) && !metadata.has(k)) {
      conflict = true;
      if (key === "settings" && k === "trackingPauses") pregnancyConflict = true;
    }
    if (k in l) value[k] = l[k];
    else delete value[k];
  }
  if (key.startsWith("day:")) {
    // Page one's offsets are relative to diary text, stored in a separate field.
    const marks = document => document.diaryStyle?.entryFonts ?? [];
    const crossedJournalEdits =
      (!equal(b.diary, r.diary) && !equal(marks(b), marks(l))) ||
      (!equal(b.diary, l.diary) && !equal(marks(b), marks(r)));
    if (crossedJournalEdits && (!equal(l.diary, r.diary) || !equal(marks(l), marks(r)))) {
      conflict = true;
      if ("diary" in l) value.diary = l.diary;
      else delete value.diary;
      if (value.diaryStyle) {
        value.diaryStyle = { ...value.diaryStyle };
        if (l.diaryStyle?.entryFonts?.length) value.diaryStyle.entryFonts = l.diaryStyle.entryFonts;
        else delete value.diaryStyle.entryFonts;
      }
    }
    const fields = [
      "kind",
      "confirmed",
      "flow",
      "mucus",
      "bleedingType",
      "otherObservation",
      "otherBleeding",
      "otherDischarge",
      "periodPosition",
      "periodStart",
      "periodEnd",
      "unexpected",
      "anchorDecision",
    ];
    const group = (v) =>
      Object.fromEntries(fields.map((k) => [k, v[k] ?? null]));
    if (!equal(group(b), group(l))) {
      if (!equal(group(b), group(r)) && !equal(group(l), group(r)))
        conflict = true;
      for (const field of fields) {
        if (field in l) value[field] = l[field];
        else delete value[field];
      }
    }
  }
  if (key === "settings") {
    value.profileVersion =
      Math.max(l.profileVersion ?? 0, r.profileVersion ?? 0) || undefined;
    value.completed = !!(l.completed || r.completed);
  }
  return conflict && !automatic
    ? { conflict: true, value: undefined }
    : {
        value: normalizeDocument(key, value),
        ...(conflict ? { archived: true } : {}),
        ...(pregnancyConflict ? { pregnancyConflict: true } : {}),
      };
}
