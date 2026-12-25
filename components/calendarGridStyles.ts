import { StyleSheet } from "react-native";
import { createGlobalStyles, type Theme } from "@/constants/Theme";

export const calendarTodayDotSize = 6 * 1.05;
export const calendarGridStyles = (theme: Theme) => {
  const g = createGlobalStyles(theme);
  const c = theme.colors;
  return StyleSheet.create({
    monthRow: {
      flexDirection: "row",
      alignItems: "center",
    },
    monthActions: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: theme.spacing.xs, marginTop: theme.spacing.xs },
    monthTitle: {
      flex: 1,
      minHeight: theme.layout.touchTarget,
      justifyContent: "center",
    },
    month: {
      ...g.heading,
      fontSize: theme.calendar.monthFontSize,
      textAlign: "center",
    },
    arrow: {
      width: theme.layout.touchTarget,
      height: theme.layout.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    compactArrow: { width: theme.layout.touchTarget - 8 },
    arrowText: { color: c.text, fontSize: 38, lineHeight: 42 },
    grid: { flexDirection: "row", flexWrap: "wrap" },
    weekday: {
      width: "14.2857%",
      textAlign: "center",
      color: c.text,
      fontFamily: theme.fonts.body,
      fontSize: 12,
      paddingBottom: theme.spacing.sm,
    },
    cell: {
      width: "14.2857%",
      height: theme.calendar.defaultRowHeight,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 2,
    },
    columnDivider: {
      pointerEvents: "none", position: "absolute", right: 0, top: "20%", bottom: "20%",
      width: 1, backgroundColor: c.calendarInk, opacity: 0.24,
    },
    rowDivider: {
      pointerEvents: "none", position: "absolute", bottom: 0, left: "16%", right: "16%",
      height: 1, backgroundColor: c.calendarInk, opacity: 0.24,
    },
    day: {
      width: "100%",
      maxWidth: theme.calendar.dayMaxWidth,
      aspectRatio: 1,
      borderRadius: theme.radius.pill,
      alignItems: "center",
      justifyContent: "center",
    },
    dayText: {
      color: c.calendarInk,
      fontSize: theme.calendar.dayFontSize,
      fontFamily: theme.fonts.body,
    },
    legend: {
      flexDirection: "row",
      justifyContent: "center",
      flexWrap: "wrap",
      columnGap: 10,
      rowGap: 2,
      paddingBottom: theme.spacing.xs,
    },
    legendItem: { flexDirection: "row", alignItems: "center", gap: 3 },
    legendText: { ...g.caption, color: c.text, fontSize: 11 },
  });
};
