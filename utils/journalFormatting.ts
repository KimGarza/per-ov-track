import type { DiaryTextRun, DiaryFormatting, DiaryStyle } from "./cycle";

export type JournalRecord = { entry: string; format: DiaryStyle };

function compact(runs: DiaryTextRun[]) {
  const result: DiaryTextRun[] = [];
  for (const run of runs.sort((a, b) => a.start - b.start)) {
    const previous = result.at(-1);
    if (previous?.end === run.start && previous.font === run.font && previous.ink === run.ink && previous.highlight === run.highlight &&
        previous.bold === run.bold && previous.italic === run.italic && previous.underline === run.underline && previous.size === run.size) previous.end = run.end;
    else result.push({ ...run });
  }
  return result;
}

export function styleJournalRange(runs: DiaryTextRun[], start: number, end: number, formatting: Partial<DiaryFormatting>) {
  if (end <= start || !Object.keys(formatting).length) return runs;
  const boundaries = [...new Set([start, end, ...runs.flatMap(run => [run.start, run.end])])].sort((a, b) => a - b);
  let index = 0;
  return compact(boundaries.slice(0, -1).flatMap((from, i) => {
    const to = boundaries[i + 1];
    while (index < runs.length && runs[index].end <= from) index++;
    const run = runs[index]?.start <= from ? runs[index] : undefined;
    const inside = from >= start && to <= end;
    return run || inside ? [{ ...run, ...(inside ? formatting : {}), start: from, end: to }] : [];
  }));
}

export function applyJournalFont(runs: DiaryTextRun[], start: number, end: number, font: DiaryFormatting["font"]) {
  return styleJournalRange(runs, start, end, { font });
}

export function changedJournalRange(before: string, after: string, selection?: { start: number; end: number }) {
  // Use the actual selection when possible, including insertion into repeated
  // text where the same before/after strings could describe several positions.
  if (selection && selection.start >= 0 && selection.end <= before.length) {
    const { start, end: oldEnd } = selection;
    const newEnd = after.length - (before.length - oldEnd);
    if (newEnd >= start && before.slice(0, start) === after.slice(0, start) &&
        before.slice(oldEnd) === after.slice(newEnd)) return { start, oldEnd, newEnd };
  }
  let start = 0;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (start < Math.min(oldEnd, newEnd) && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return { start, oldEnd, newEnd };
}

export function adjustJournalFonts(runs: DiaryTextRun[], before: string, after: string,
  range = changedJournalRange(before, after)) {
  if (before === after || !runs.length) return runs;
  const { start, oldEnd, newEnd } = range;
  const shift = newEnd - oldEnd;
  return compact(runs.flatMap(run => [
    ...(run.start < start ? [{ ...run, end: Math.min(run.end, start) }] : []),
    ...(run.start < start && run.end > oldEnd && newEnd > start ? [{ ...run, start, end: newEnd }] : []),
    ...(run.end > oldEnd ? [{ ...run, start: Math.max(run.start, oldEnd) + shift, end: run.end + shift }] : []),
  ]));
}

type TextWithFormatting = {
  title?: string;
  entry?: string;
  titleFonts?: DiaryTextRun[];
  entryFonts?: DiaryTextRun[];
};

function reconcileFields<T extends TextWithFormatting>(base: TextWithFormatting, local: TextWithFormatting, remote: TextWithFormatting, merged: T): T {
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
