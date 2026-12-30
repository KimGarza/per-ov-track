// Only months with actual stored records are eligible; never fill gaps.
export function toggleTrackedMonth(selected: readonly string[], available: readonly string[], month: string) {
  const eligible = selected.filter(value => available.includes(value));
  if (!available.includes(month)) return [...new Set(eligible)].sort();
  return [...new Set(eligible.includes(month) ? eligible.filter(value => value !== month) : [...eligible, month])].sort();
}
export function selectTrackedMonthRange(available: readonly string[], month: string, today: string, direction: "earlier" | "through-now") {
  if (!available.includes(month)) return [];
  return [...new Set(available.filter(value => direction === "earlier" ? value <= month : value >= month && value <= today.slice(0, 7)))].sort();
}
