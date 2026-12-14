import type { DiaryFontRun, DiaryFormatting } from "./cycle";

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
