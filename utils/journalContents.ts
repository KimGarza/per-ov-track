import { parseDate, type CycleData, type DiaryFormatting } from "./cycle";

export type PageAddress = { day: string; number: number };
export type ContentsEntry = PageAddress & { title?: string; bookNumber?: number; modifiedAt?: string; contentsStyle?: DiaryFormatting };

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export const modifiedDateLabel = (timestamp: string) => shortDate.format(new Date(timestamp));

export function dateLabel(day: string, short = false) {
  return (short ? shortDate : longDate).format(parseDate(day));
}

export function contentsFor(data: CycleData): ContentsEntry[] {
  const dates = new Set([...Object.keys(data.diary ?? {}), ...Object.keys(data.diaryStyles ?? {})]);
  return [...dates].sort().reverse().flatMap(day => {
    const style = data.diaryStyles?.[day];
    const entry = (number: number, title?: string, contentsStyle?: DiaryFormatting): ContentsEntry => ({
      day, number, title, bookNumber: style?.bookPages?.[number]?.number,
      modifiedAt: style?.bookPages?.[number]?.modifiedAt,
      ...(contentsStyle ? { contentsStyle } : {}),
    });
    const pages = Object.entries(style?.pages ?? {}).filter(([, page]) => page.title || page.entry || page.dated).map(([number, page]) =>
      entry(Number(number), page.title, page.contentsStyle)).sort((a, b) => a.number - b.number);
    const includeFirst = !!data.diary?.[day] || !!style?.title || !!style?.dated;
    return includeFirst ? [entry(1, style?.title, style?.contentsStyle), ...pages] : pages;
  }).sort((a, b) => (a.bookNumber ?? a.number) - (b.bookNumber ?? b.number));
}

const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function filterContents(entries: ContentsEntry[], query: string) {
  if (!query.trim()) return entries;
  const page = /(?:^|\s)(?:page|p)\s*#?\s*(\d+)\b/i.exec(query);
  const dateQuery = page ? query.replace(page[0], " ") : query;
  const iso = /\b\d{4}-\d{2}(?:-\d{2})?\b/.exec(dateQuery)?.[0];
  const filters = normalize(iso ? dateQuery.replace(iso, " ") : dateQuery).split(" ").filter(Boolean);
  return entries.filter(entry => {
    const displayNumber = entry.bookNumber ?? entry.number;
    if (page && displayNumber !== Number(page[1])) return false;
    if (iso && !entry.day.startsWith(iso)) return false;
    if (!filters.length) return true;
    if (!page && !iso && /^\d+$/.test(query.trim()) && Number(query.trim()) === displayNumber) return true;
    const values = normalize(`${dateLabel(entry.day)} ${dateLabel(entry.day, true)} ${entry.title ?? ""}`).split(" ");
    return filters.every(filter => /^\d+$/.test(filter)
      ? values.includes(filter.replace(/^0+(?=\d)/, ""))
      : values.some(word => word.includes(filter)));
  });
}

export function nextJournalPage(entries: ContentsEntry[]) {
  return entries.reduce((highest, entry) => Math.max(highest, entry.bookNumber ?? entry.number), 0) + 1;
}

export const contentsSlots = (bookHeight: number, fontScale: number) =>
  Math.max(1, Math.floor((bookHeight * 0.73 - 30 * fontScale - Math.max(36, 20 * fontScale + 12)) / (52 * Math.max(1, fontScale))));
