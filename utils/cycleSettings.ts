import { type CycleData } from './cycle';
import { type CycleOnboarding } from './onboarding';
export function predictionData(data: CycleData, config: CycleOnboarding): CycleData {
  if (!config.predictionStart) return data;
  return { ...data, days: Object.fromEntries(Object.entries(data.days).filter(([day]) => day >= config.predictionStart!)) };
}
export function recordedDates(data: CycleData) {
  return [...new Set([data.days,data.journal,data.observations,data.pendingDays,data.diary,data.diaryStyles,data.reflections].flatMap(map => Object.keys(map ?? {})))].sort();
}
