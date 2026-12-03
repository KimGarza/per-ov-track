export const isCalendarDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000-') && Number.isFinite(Date.parse(value + 'T12:00:00Z')) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export function parseResetRange(input, today = new Date().toISOString().slice(0, 10)) {
  if (!input || !['all', 'from'].includes(input.scope)) return null;
  if (input.scope === 'all') return { scope: 'all', from: null, through: null };
  const through = input.through ?? today;
  // Client's local today may differ from UTC by one calendar day.
  const latest = new Date(`${today}T12:00:00Z`); latest.setUTCDate(latest.getUTCDate() + 1);
  if (!isCalendarDate(input.from) || !isCalendarDate(through) || input.from > through || through > latest.toISOString().slice(0, 10)) return null;
  return { scope: 'from', from: input.from, through };
}
