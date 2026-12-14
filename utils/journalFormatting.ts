import type { DiaryFontRun, DiaryFormatting, DiaryStyle } from "./cycle";

export type JournalRecord = { entry: string; format: DiaryStyle };

function compact(runs: DiaryFontRun[]) {
  const result: DiaryFontRun[] = [];
  for (const run of runs.sort((a, b) => a.start - b.start)) {
    const previous = result.at(-1);
    if (previous?.end === run.start && previous.font === run.font) previous.end = run.end;
    else result.push({ ...run });
  }
  return result;
}

export function applyJournalFont(runs: DiaryFontRun[], start: number, end: number, font: DiaryFormatting["font"]) {
  return compact([
    ...runs.flatMap(run => [
      ...(run.start < start ? [{ ...run, end: Math.min(run.end, start) }] : []),
      ...(run.end > end ? [{ ...run, start: Math.max(run.start, end) }] : []),
    ]),
    { start, end, font },
  ]);
}

export function adjustJournalFonts(runs: DiaryFontRun[], before: string, after: string) {
  if (before === after || !runs.length) return runs;
  let start = 0;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (start < Math.min(oldEnd, newEnd) && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const shift = newEnd - oldEnd;
  return compact(runs.flatMap(run => [
    ...(run.start < start ? [{ ...run, end: Math.min(run.end, start) }] : []),
    ...(run.start < start && run.end > oldEnd && newEnd > start ? [{ ...run, start, end: newEnd }] : []),
    ...(run.end > oldEnd ? [{ ...run, start: Math.max(run.start, oldEnd) + shift, end: run.end + shift }] : []),
  ]));
}

type TextWithFonts = {
  title?: string;
  entry?: string;
  titleFonts?: DiaryFontRun[];
  entryFonts?: DiaryFontRun[];
};

function reconcileFields<T extends TextWithFonts>(base: TextWithFonts, local: TextWithFonts, remote: TextWithFonts, merged: T): T {
  const result = { ...merged };
  for (const field of ["title", "entry"] as const) {
    const key = field === "title" ? "titleFonts" : "entryFonts";
    const owner = JSON.stringify(local[key] ?? []) !== JSON.stringify(base[key] ?? []) ? local : remote;
    const adjusted = adjustJournalFonts(owner[key] ?? [], owner[field] ?? "", merged[field] ?? "");
    if (adjusted.length) result[key] = adjusted;
    else delete result[key];
  }
  return result;
}

// Offsets belong to the text they were measured against. The normal draft merge
// handles unrelated values, and this step moves the selected fonts to its text.
export function reconcileJournalDraft(base: JournalRecord, local: JournalRecord, remote: JournalRecord, merged: JournalRecord): JournalRecord {
  const main = (record: JournalRecord) => ({ ...record.format, entry: record.entry });
  const { entry, ...format } = reconcileFields(main(base), main(local), main(remote), main(merged));
  if (format.pages) {
    format.pages = Object.fromEntries(Object.entries(format.pages).map(([number, page]) => [
      number,
      reconcileFields(base.format.pages?.[number] ?? {}, local.format.pages?.[number] ?? {},
        remote.format.pages?.[number] ?? {}, page),
    ]));
  }
  return { entry, format };
}
