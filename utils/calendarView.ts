export const calendarViews = ["month", "agenda", "cycle"] as const;
export type CalendarView = (typeof calendarViews)[number];
export const calendarViewLabels = { month: "Month", agenda: "Day-by-day", cycle: "Cycle" };

export const initialCalendarView = {
  view: "month" as CalendarView,
  defaultView: "month" as CalendarView,
  selected: false,
  defaultSaved: false,
};

type CalendarViewAction =
  | { type: "loaded"; value: string | null }
  | { type: "select" | "saved"; value: CalendarView };

export function calendarViewReducer(state: typeof initialCalendarView, action: CalendarViewAction) {
  if (action.type === "select") return { ...state, view: action.value, selected: true };
  if (action.type === "saved") return { ...state, defaultView: action.value, defaultSaved: true };
  const saved = calendarViews.find(view => view === action.value);
  if (!saved || state.defaultSaved) return state;
  return { ...state, defaultView: saved, view: state.selected ? state.view : saved };
}
