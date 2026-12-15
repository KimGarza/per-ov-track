import { parseDate, type CycleData } from "./cycle";

export type PageAddress = { day: string; number: number };
export type ContentsEntry = PageAddress & { title?: string; bookNumber?: number; modifiedAt?: string };

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export const modifiedDateLabel = (timestamp: string) => shortDate.format(new Date(timestamp));

export function dateLabel(day: string, short = false) {
  return (short ? shortDate : longDate).format(parseDate(day));
}

export function contentsFor(data: CycleData, initialDay: string, today: string): ContentsEntry[] {
  const dates = new Set([initialDay, today, ...Object.keys(data.diary ?? {}), ...Object.keys(data.diaryStyles ?? {})]);
  return [...dates].sort().reverse().flatMap(day => {
    const style = data.diaryStyles?.[day];
    const entry = (number: number, title?: string): ContentsEntry => ({
      day, number, title, bookNumber: style?.bookPages?.[number]?.number,
      modifiedAt: style?.bookPages?.[number]?.modifiedAt,
    });
    const pages = Object.entries(style?.pages ?? {}).map(([number, page]) =>
      entry(Number(number), page.title)).sort((a, b) => a.number - b.number);
    const includeFirst = day === initialDay || day === today || !!data.diary?.[day] || !!style?.title || !!style?.dated;
    return includeFirst ? [entry(1, style?.title), ...pages] : pages;
  });
}

export const contentsSlots = (bookHeight: number, fontScale: number) =>
  Math.max(1, Math.floor((bookHeight * 0.73 - 50 * Math.max(1, fontScale)) / (52 * Math.max(1, fontScale))));
