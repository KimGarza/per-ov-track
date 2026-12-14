export const diaryFonts = ["theme", "CormorantGaramond", "SpaceMono", "system", "Kalam", "DancingScript"];
export const maxJournalFontRuns = 80;

export function validJournalMarks(marks, length) {
  if (marks === undefined) return true;
  if (!Array.isArray(marks) || marks.length > maxJournalFontRuns) return false;
  let end = 0;
  for (const mark of marks) {
    if (!mark || Object.keys(mark).length !== 3 || !Number.isSafeInteger(mark.start) ||
        !Number.isSafeInteger(mark.end) || mark.start < end || mark.end <= mark.start ||
        mark.end > length || !diaryFonts.includes(mark.font)) return false;
    end = mark.end;
  }
  return true;
}
