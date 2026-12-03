import { type CycleData, type CycleKind } from './cycle';
import { cycleTimeline } from './cycleModel';
export type PregnancyIntent = 'trying' | 'struggling' | 'no' | 'pregnant' | 'unsure';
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
};
export const defaultOnboarding = (): CycleOnboarding => ({ completed: false, cycleLength: 28, periodLength: 5, profileVersion: 2 });
export function predictedCalendar(data: CycleData, config: CycleOnboarding, today: string, month: Date): Record<string, CycleKind> {
  return cycleTimeline(data, config, today, month).predicted;
}
