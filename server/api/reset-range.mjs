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

// Each range gets its own sync generation so older clients also discard affected drafts.
export function parseMonthReset(input, now = Date.now()) {
  const latestMonth = new Date(now + 86400000).toISOString().slice(0, 7);
  if (!Array.isArray(input.months) || !input.months.length || input.months.length > 1200)
    return null;
  if (!input.months.every(month => typeof month === "string" && month <= latestMonth && isCalendarDate(month + "-01")))
    return null;
  return [...new Set(input.months)].sort().map(month => {
    const end = new Date(month + "-01T12:00:00Z");
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return { from: month + "-01", through: end.toISOString().slice(0, 10) };
  });
}
