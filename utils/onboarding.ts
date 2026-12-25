import type { CycleData, CycleKind } from './cycle';
import { cycleTimeline } from './cycleModel';
export type PregnancyIntent = 'trying' | 'struggling' | 'no' | 'pregnant' | 'unsure';
export type PredictionExclusion = { from: string; through: string; kind?: CycleKind };
export const pregnancyTestTypes = { analog: "Analog", digital: "Digital", blood: "Blood", doctor: "Doctor’s test", other: "Other" } as const;
export type PregnancyTest = { id?: string; day: string; result: "positive" | "negative" | "unclear"; type?: keyof typeof pregnancyTestTypes };
export const pregnancyStatusLabels = {
  pregnant: "I’m pregnant", unsure: "I’m not sure", notPregnant: "I’m not pregnant",
  ended: "Pregnancy ended", birth: "Baby was born",
} as const;
export type PregnancyDates = { lastPeriod?: string; conception?: string; dueDate?: string };
export type PregnancyStatusEvent = { id?: string; day: string; status: keyof typeof pregnancyStatusLabels; details?: PregnancyDates };
export type PregnancyReport = {
  reason: "late" | "test" | "notPregnant";
  decision: "keep" | "pause" | "pregnant" | "notYet" | "unsure";
  tests?: PregnancyTest[];
  lateDays?: string[];
  expectedPeriod?: string;
  expectedPeriodsByDay?: Record<string, string>;
  lastMenstrualStartsByDay?: Record<string, { day: string; estimated?: boolean }>;
  statusEvents?: PregnancyStatusEvent[];
  statusBreaks?: string[];
  calendarClears?: { from: string; through: string }[];
  calendarArchived?: boolean;
  resolved?: boolean;
  outcome?: "ended" | "birth" | "cycleResumed" | "archived";
};
export type TrackingPause = {
  from: string; through?: string; status: "pending" | "pregnant" | "ended" | "postpartum" | "resolved";
  reportKey?: string; confirmedOn?: string; conception?: string; dueDate?: string; lastPeriod?: string; birthDate?: string; outcomeRecordedOn?: string;
  tests?: PregnancyTest[]; returnEstimate?: boolean; returnEstimateDay?: string; outcomeDateKnown?: boolean; waitForAnchor?: boolean;
  frozenThrough?: string; frozenSettings?: { cycleLength: number; periodLength: number; ovulationDay?: number };
};
export type CycleOnboarding = {
  completed: boolean;
  lastPeriodStart?: string;
  lastOvulation?: string;
  pregnancyIntent?: PregnancyIntent;
  cycleLength: number;
  periodLength: number;
  ovulationDay?: number;
  predictionStart?: string;
  useCustomLengths?: boolean;
  predictionsEnabled?: boolean;
  profileVersion?: 2;
  questionnaireStatus?: 'partial' | 'skipped' | 'completed';
  noticeDismissed?: boolean;
  questionnaireStep?: number;
  regularity?: 'regular' | 'variable' | 'unknown';
  typicalFlow?: 'light' | 'normal' | 'heavy' | 'varies' | 'unknown';
  cycleLengthKnown?: boolean;
  periodLengthKnown?: boolean;
  contraception?: 'none' | 'hormonal' | 'nonhormonal' | 'stopped' | 'unknown';
  contraceptiveMethod?: string;
  pregnant?: boolean;
  postpartum?: boolean;
  breastfeeding?: boolean;
  trackingGoal?: 'understand' | 'symptoms' | 'conceive' | 'other';
  lastPeriodApproximate?: boolean;
  predictionExclusions?: PredictionExclusion[];
  predictionRefresh?: string;
  trackingPauses?: TrackingPause[];
  pregnancyTests?: PregnancyTest[];
  pregnancyReports?: Record<string, PregnancyReport>;
  alwaysShowPregnancy?: boolean;
  showPregnancyTracker?: boolean;
  showPregnancyWeeks?: boolean;
};
export function reportVisibleOnDay(report: PregnancyReport, day: string) {
  return !report.calendarArchived && !report.calendarClears?.some(range => range.from <= day && range.through >= day);
}

export function reportLateDays(report: PregnancyReport, start: string) {
  return report.lateDays ? [...new Set(report.lateDays)] : report.reason === "late" ? [start] : [];
}

export function pregnancyReportKey(settings: CycleOnboarding, day: string, useOpen = false) {
  const reports = Object.entries(settings.pregnancyReports ?? {}).sort(([a], [b]) => b.localeCompare(a));
  const matches = ([key, report]: [string, PregnancyReport]) =>
    reportVisibleOnDay(report, day) && (reportLateDays(report, key).includes(day) || report.tests?.some(test => test.day === day) || report.statusEvents?.some(event => event.day === day));
  return reports.find(entry => !entry[1].resolved && matches(entry))?.[0] ??
    reports.find(entry => reportVisibleOnDay(entry[1], day) && reportLateDays(entry[1], entry[0]).includes(day))?.[0] ??
    reports.find(matches)?.[0] ??
    reports.find(([key, report]) => reportVisibleOnDay(report, day) && key === day && report.reason === "notPregnant" && !!report.resolved && report.statusEvents === undefined && !report.outcome)?.[0] ??
    (useOpen ? reports.find(([, report]) => !report.resolved)?.[0] : undefined);
}

export function pregnancyReportForDay(settings: CycleOnboarding, day: string): PregnancyReport | undefined {
  const key = pregnancyReportKey(settings, day);
  const report = key ? settings.pregnancyReports?.[key] : undefined;
  const tests = [
    ...Object.values(settings.pregnancyReports ?? {}).flatMap(report => reportVisibleOnDay(report, day) ? report.tests?.filter(t => t.day === day) ?? [] : []),
    ...(settings.pregnancyTests ?? []).filter(t => t.day === day),
  ];
  const late = !!(key && report && reportLateDays(report, key).includes(day));
  const pause = settings.trackingPauses?.find(p => p.from === day);
  const statusEvents = report?.statusEvents?.filter(event => event.day === day);
  if (!late && !tests.length && !statusEvents?.length && !pause && !report?.resolved) return undefined;
  return {
    ...report, reason: late || !tests.length ? "late" : "test",
    decision: report?.decision ?? (pause?.status === "pregnant" || pause?.status === "postpartum" ? "pregnant" : pause ? "pause" : "keep"),
    ...(late ? { lateDays: [day] } : { lateDays: [] }),
    tests, statusEvents,
  };
}

export function pregnancyReportLabels(report?: PregnancyReport) {
  if (!report) return [];
  const decision = { keep: "Keep tracking", pause: "Predictions paused", pregnant: "Pregnancy tracking", notYet: "Not yet · predictions paused", unsure: "Not sure · predictions paused" }[report.decision];
  return [...(report.lateDays?.length || report.reason === "late" && report.lateDays === undefined ? ["I'm late"] : []),
    ...(report.tests ?? []).map(t => `Test · ${t.result === "unclear" ? "Unclear / invalid" : t.result}${t.type ? ` · ${pregnancyTestTypes[t.type]}` : ""}`),
    ...(report.statusEvents ?? []).map(event => pregnancyStatusLabels[event.status]),
    report.outcome === "archived" ? "Saved to history" : report.outcome === "birth" ? "Baby was born" : report.outcome === "ended" ? "Pregnancy ended" : report.outcome === "cycleResumed" ? "Cycle tracking resumed" : report.resolved ? report.statusEvents?.length ? "" : "I'm not pregnant" : decision].filter(Boolean);
}
export const defaultOnboarding = (): CycleOnboarding => ({ completed: false, cycleLength: 28, periodLength: 5, profileVersion: 2 });
export function predictedCalendar(data: CycleData, config: CycleOnboarding, today: string, month: Date): Record<string, CycleKind> {
  return cycleTimeline(data, config, today, month).predicted;
}
