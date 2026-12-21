import { parseDate, type CycleData, type CycleKind } from './cycle';
import { cycleTimeline } from './cycleModel';
export type PregnancyIntent = 'trying' | 'struggling' | 'no' | 'pregnant' | 'unsure';
export type PredictionExclusion = { from: string; through: string; kind?: CycleKind };
export type PregnancyTest = { day: string; result: "positive" | "negative" | "unclear" };
export type PregnancyReport = {
  reason: "late" | "test" | "notPregnant";
  decision: "keep" | "pause" | "pregnant" | "notYet" | "unsure";
  tests?: PregnancyTest[];
};
export type TrackingPause = {
  from: string; through?: string; status: "pending" | "pregnant" | "ended" | "postpartum" | "resolved";
  confirmedOn?: string; conception?: string; dueDate?: string; lastPeriod?: string; birthDate?: string;
  tests?: PregnancyTest[]; returnEstimate?: boolean; outcomeDateKnown?: boolean; waitForAnchor?: boolean;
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
};
// Legacy records remain visible without duplicating them into new reports
// until the user deliberately edits that date.
export function pregnancyReportForDay(settings: CycleOnboarding, day: string): PregnancyReport | undefined {
  if (settings.pregnancyReports?.[day]) return settings.pregnancyReports[day];
  const tests = (settings.pregnancyTests ?? []).filter(t => t.day === day);
  const pause = settings.trackingPauses?.find(p => p.from === day);
  if (!tests.length && !pause) return undefined;
  return { reason: tests.length ? "test" : "late", decision: pause?.status === "pregnant" || pause?.status === "postpartum" ? "pregnant" : pause ? "pause" : "keep", ...(tests.length ? { tests } : {}) };
}
export function pregnancyReportLabels(report?: PregnancyReport) {
  if (!report) return [];
  const decision = { keep: "Keep tracking", pause: "Predictions paused", pregnant: "Pregnancy tracking", notYet: "Not yet · predictions paused", unsure: "Not sure · predictions paused" }[report.decision];
  return [...(report.reason === "late" ? ["I'm late"] : report.reason === "notPregnant" ? ["Not pregnant"] : []),
    ...(report.tests ?? []).map(t => `Test · ${t.result === "unclear" ? "Unclear / invalid" : t.result}${report.tests!.length > 1 ? " (" + parseDate(t.day).toLocaleDateString() + ")" : ""}`), decision];
}
export const defaultOnboarding = (): CycleOnboarding => ({ completed: false, cycleLength: 28, periodLength: 5, profileVersion: 2 });
export function predictedCalendar(data: CycleData, config: CycleOnboarding, today: string, month: Date): Record<string, CycleKind> {
  return cycleTimeline(data, config, today, month).predicted;
}
