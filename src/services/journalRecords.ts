import { defaultDiaryStyle } from "@/components/JournalTools";
import { emptyCycleData, type CycleData, type DiaryFormatting, type DiaryPage, type DiaryStyle } from "@/utils/cycle";
import type { JournalRecord } from "@/utils/journalFormatting";

export const pageKey = (day: string, slot: number) => `journal:${day}:${slot}`;

export function pagesIn(record: JournalRecord): Record<number, DiaryPage> {
  const { title, dated, displayDate, titleFonts, entryFonts, contentsStyle, font, ink, highlight, pages } = record.format;
  const result: Record<number, DiaryPage> = { ...pages };
  if (record.entry || title || dated) result[1] = {
    entry: record.entry, title: title ?? "", dated, displayDate, titleFonts, entryFonts, contentsStyle,
    style: { font, ink, highlight },
  };
  return result;
}

export function legacyPages(legacy: { diary?: string; diaryStyle?: DiaryStyle } | null) {
  return legacy ? pagesIn({ entry: legacy.diary ?? "", format: legacy.diaryStyle ?? defaultDiaryStyle }) : {};
}

export function updateContentsFormat(page: DiaryPage, change: Partial<DiaryFormatting>): DiaryPage {
  return { ...page, contentsStyle: { ...defaultDiaryStyle, ...page.contentsStyle, ...change } };
}

export function journalData(pages: [string, DiaryPage, { number?: number; modifiedAt?: string }][]): CycleData {
  const data: CycleData = { ...emptyCycleData(), diary: {}, diaryStyles: {} };
  for (const [key, page, metadata] of pages) {
    const [, day, suffix] = key.split(":");
    const slot = Number(suffix);
    const style = data.diaryStyles![day] ??= { ...defaultDiaryStyle };
    if (slot === 1) {
      data.diary![day] = page.entry;
      const { entry: _entry, style: formatting, ...columns } = page;
      Object.assign(style, formatting, columns);
    } else {
      (style.pages ??= {})[slot] = page;
    }
    if (metadata.number) (style.bookPages ??= {})[slot] = {
      number: metadata.number, ...(metadata.modifiedAt && { modifiedAt: metadata.modifiedAt }),
    };
  }
  return data;
}
