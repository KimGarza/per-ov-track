import { type CycleData } from './cycle';
import type { CycleOnboarding } from "./onboarding";
export function recordedDates(data: CycleData, settings?: CycleOnboarding) {
  return [...new Set([data.days,data.journal,data.observations,data.pendingDays,data.diary,data.diaryStyles,data.reflections].flatMap(map => Object.keys(map ?? {})).concat(Object.keys(settings?.pregnancyReports ?? {}), (settings?.pregnancyTests ?? []).map(t => t.day), Object.values(settings?.pregnancyReports ?? {}).flatMap(r => (r.tests ?? []).map(t => t.day)), (settings?.trackingPauses ?? []).flatMap(p => [p.from, ...(p.through ? [p.through] : [])])))].sort();
}
