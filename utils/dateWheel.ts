import { dateKey, parseDate } from "./cycle";

export type WheelPart = "month" | "day" | "year";
export type WheelRules = {
  minDate?: string;
  maxDate?: string;
  monthOnly?: boolean;
  allowedMonths?: readonly string[];
};

const firstDate = "1900-01-01";
const lastDate = "2200-12-31";
const from = (rules: WheelRules) => rules.minDate ?? firstDate;
const through = (rules: WheelRules) => rules.maxDate ?? lastDate;
const sequence = (first: number, last: number) => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
const monthStart = (key: string) => key.slice(0, 7) + "-01";
const keyFor = (year: number, month: number, day: number) => dateKey(new Date(year, month - 1, day, 12));

function availableMonths(rules: WheelRules) {
  return rules.allowedMonths && [...new Set(rules.allowedMonths.map(monthStart))]
    .filter(key => key >= monthStart(from(rules)) && key <= monthStart(through(rules)))
    .sort();
}

export function wheelDate(value: string | undefined, fallback: string, rules: WheelRules): string {
  let key = value || fallback;
  try { parseDate(key); } catch { key = fallback; }
  if (rules.monthOnly) key = monthStart(key);
  const lower = rules.monthOnly ? monthStart(from(rules)) : from(rules);
  const upper = rules.monthOnly ? monthStart(through(rules)) : through(rules);
  key = key < lower ? lower : key > upper ? upper : key;
  const allowed = availableMonths(rules);
  return allowed?.find(month => month >= key) ?? allowed?.at(-1) ?? key;
}

export function wheelOptions(key: string, part: WheelPart, rules: WheelRules) {
  const [year, month] = key.split("-").map(Number);
  const [firstYear, firstMonth, firstDay] = from(rules).split("-").map(Number);
  const [lastYear, lastMonth, lastDay] = through(rules).split("-").map(Number);
  const allowed = availableMonths(rules);
  if (part === "year") {
    return allowed ? [...new Set(allowed.map(date => Number(date.slice(0, 4))))] : sequence(firstYear, lastYear);
  }
  if (part === "month") {
    return allowed ? allowed.filter(date => Number(date.slice(0, 4)) === year).map(date => Number(date.slice(5, 7)))
      : sequence(year === firstYear ? firstMonth : 1, year === lastYear ? lastMonth : 12);
  }
  const lastOfMonth = new Date(year, month, 0).getDate();
  return sequence(year === firstYear && month === firstMonth ? firstDay : 1,
    year === lastYear && month === lastMonth ? lastDay : lastOfMonth);
}

export function setWheelPart(key: string, part: WheelPart, value: number, rules: WheelRules) {
  const [previousYear, previousMonth, previousDay] = key.split("-").map(Number);
  const year = part === "year" ? value : previousYear;
  const targetMonth = part === "month" ? value : previousMonth;
  const candidates = wheelOptions(keyFor(year, 1, 1), "month", rules);
  const month = candidates.reduce((best, candidate) =>
    Math.abs(candidate - targetMonth) < Math.abs(best - targetMonth) ? candidate : best, candidates[0] ?? targetMonth);
  const day = rules.monthOnly ? 1 : Math.min(part === "day" ? value : previousDay, new Date(year, month, 0).getDate());
  return wheelDate(keyFor(year, month, day), key, rules);
}

export function wheelDateText(key: string, monthOnly = false) {
  return parseDate(monthOnly ? monthStart(key) : key).toLocaleDateString(undefined, monthOnly
    ? { month: "long", year: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" });
}

export const wheelMonthText = (month: number) =>
  new Date(2020, month - 1, 1).toLocaleDateString(undefined, { month: "short" });


export function jumpDateBounds(today: string, recorded: readonly string[], minimum?: string) {
  const [year, month, day] = today.split("-").map(Number);
  const shifted = (offset: number) => keyFor(year + offset, month,
    Math.min(day, new Date(year + offset, month, 0).getDate()));
  const past = recorded.reduce((first, date) => date < first ? date : first, shifted(-100));
  const future = recorded.reduce((last, date) => date > last ? date : last, shifted(10));
  return { minDate: minimum && minimum > past ? minimum : past, maxDate: future };
}
