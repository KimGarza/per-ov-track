export const diaryFonts = ["theme", "CormorantGaramond", "SpaceMono", "system", "Kalam", "DancingScript"];
export const maxJournalRuns = 80;

export function validJournalMarks(marks, length) {
  if (marks === undefined) return true;
  if (!Array.isArray(marks) || marks.length > maxJournalRuns) return false;
  let end = 0;
  for (const mark of marks) {
    if (!mark || Object.keys(mark).some(key => !['start', 'end', 'font', 'ink', 'highlight'].includes(key)) ||
        Object.keys(mark).length < 3 || !Number.isSafeInteger(mark.start) ||
        !Number.isSafeInteger(mark.end) || mark.start < end || mark.end <= mark.start ||
        mark.end > length ||
        ('font' in mark && !diaryFonts.includes(mark.font)) ||
        ('ink' in mark && !['text', 'rose', 'olive', 'pink', 'plum', 'violet'].includes(mark.ink)) ||
        ('highlight' in mark && !['none', 'rose', 'sage'].includes(mark.highlight))) return false;
    end = mark.end;
  }
  return true;
}
