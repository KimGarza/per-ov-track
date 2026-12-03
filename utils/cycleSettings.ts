import { type CycleData } from './cycle';
export function recordedDates(data: CycleData) {
  return [...new Set([data.days,data.journal,data.observations,data.pendingDays,data.diary,data.diaryStyles,data.reflections].flatMap(map => Object.keys(map ?? {})))].sort();
}
