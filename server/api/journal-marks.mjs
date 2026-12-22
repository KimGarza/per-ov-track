export const diaryFonts = ["theme", "CormorantGaramond", "SpaceMono", "system", "Kalam", "DancingScript", "Allura", "PatrickHand"];
export const maxJournalRuns = 80;

export function validJournalMarks(marks, length) {
  if (marks === undefined) return true;
  if (!Array.isArray(marks) || marks.length > maxJournalRuns) return false;
  let end = 0;
  for (const mark of marks) {
    if (!mark || Object.keys(mark).some(key => !['start', 'end', 'font', 'ink', 'highlight', 'bold', 'italic', 'underline', 'size'].includes(key)) ||
        Object.keys(mark).length < 3 || !Number.isSafeInteger(mark.start) ||
        !Number.isSafeInteger(mark.end) || mark.start < end || mark.end <= mark.start ||
        mark.end > length ||
        ('font' in mark && !diaryFonts.includes(mark.font)) ||
        ('ink' in mark && !['text', 'rose', 'olive', 'pink', 'plum', 'violet'].includes(mark.ink)) ||
        ('highlight' in mark && !['none', 'rose', 'sage', 'purple', 'blue'].includes(mark.highlight)) ||
        ['bold', 'italic', 'underline'].some(key => key in mark && typeof mark[key] !== 'boolean') ||
        ('size' in mark && (!Number.isInteger(mark.size) || mark.size < 10 || mark.size > 28))) return false;
    end = mark.end;
  }
  return true;
}
