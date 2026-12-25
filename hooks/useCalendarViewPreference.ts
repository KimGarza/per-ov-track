import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useReducer, useRef, useState } from "react";
import { useOverlayHistory } from "./useOverlayHistory";
import { calendarViewReducer, initialCalendarView, type CalendarView } from "@/utils/calendarView";

export function useCalendarViewPreference(account?: string) {
  const preferenceKey = account ? `crimson:calendar-view:${account}` : undefined;
  const [{ view, defaultView }, dispatchView] = useReducer(calendarViewReducer, initialCalendarView);
  const [expanded, setExpanded] = useState(false);
  useOverlayHistory(expanded ? 1 : 0, () => setExpanded(false), true);
  const [preferenceError, setPreferenceError] = useState(false);
  useEffect(() => {
    if (!preferenceKey) return;
    let active = true;
    void AsyncStorage.getItem(preferenceKey).then((saved) => {
      if (active) dispatchView({ type: "loaded", value: saved });
    }).catch(() => {});
    return () => { active = false; };
  }, [preferenceKey]);
  const savingDefault = useRef(false);
  const saveDefaultView = async (option: CalendarView) => {
    if (!preferenceKey || savingDefault.current || option === defaultView) return;
    savingDefault.current = true;
    setPreferenceError(false);
    try {
      await AsyncStorage.setItem(preferenceKey, option);
      dispatchView({ type: "saved", value: option });
    } catch {
      setPreferenceError(true);
    } finally {
      savingDefault.current = false;
    }
  };
  return { preferenceKey, view, defaultView, dispatchView, expanded, setExpanded, preferenceError, saveDefaultView };
}
