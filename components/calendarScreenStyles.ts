import { StyleSheet } from "react-native";
import { createGlobalStyles, type Theme } from "@/constants/Theme";

export const createCalendarScreenStyles = (theme: Theme, width: number) => {
  const c = theme.colors;
  const g = createGlobalStyles(theme);
  const brandSize = Math.max(18, Math.min(35, Math.floor((width - 185) / 7)));
  const crossHeight = brandSize + 18;
  return StyleSheet.create({
    content: {
      paddingHorizontal: theme.spacing.sm,
      paddingTop: 0,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: width < 400 ? theme.spacing.xs : theme.spacing.sm,
      paddingBottom: theme.spacing.xs,
    },
    brandGroup: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 },
    brandCross: { width: crossHeight * 2 / 3, height: crossHeight },
    brand: {
      fontFamily: theme.fonts.heading,
      fontSize: brandSize,
      lineHeight: brandSize + 3,
      letterSpacing: -0.4,
      color: c.onBackground,
      minWidth: 0,
      flexShrink: 1,
    },
    optionsPanel: { zIndex: 2, padding: 4, marginBottom: theme.spacing.sm, backgroundColor: c.viewOptions.background ?? c.surface, borderColor: c.viewOptions.border },
    optionsInner: { padding: theme.spacing.sm, gap: theme.spacing.xs, borderWidth: 1, borderColor: c.viewOptions.border, borderRadius: theme.radius.card - 4 },
    closeViewOptions: { position: "absolute", right: 0, top: 0, minWidth: 30, minHeight: 32, alignItems: "center", justifyContent: "center" },
    optionsTitle: { minHeight: 32, paddingHorizontal: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
    optionsHeading: { ...g.heading, color: c.viewOptions.text, fontSize: 22, fontStyle: "italic", textAlign: "center" },
    titleAccent: { flex: 1, maxWidth: 135, height: 12 },
    optionsPicker: { position: "relative", zIndex: 1 },
    viewTabs: { flexDirection: "row", borderWidth: 1, borderColor: c.viewOptions.border, borderRadius: theme.radius.sm },
    viewTab: { flex: 1, gap: 2, minHeight: 54, paddingHorizontal: 2, alignItems: "center", justifyContent: "center" },
    activeView: { backgroundColor: c.viewOptions.selected, borderRadius: theme.radius.sm },
    defaultView: { flexDirection: "row", alignItems: "center", gap: 4 },
    viewTabSelect: { width: "100%", minHeight: 30, alignItems: "center", justifyContent: "center", gap: 2 },
    optionsText: { color: c.viewOptions.text },
    setDefaultAction: { maxWidth: "100%", minHeight: 26, alignItems: "center", justifyContent: "center" },
    setDefaultLabel: { paddingHorizontal: 5, paddingVertical: 3, borderWidth: 1, borderColor: c.viewOptions.actionBorder, borderRadius: theme.radius.sm, color: c.viewOptions.action, fontSize: 11, textAlign: "center" },
    calendarIcon: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    cycleDataAction: { flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing.xs, minHeight: 32, paddingHorizontal: width < 360 ? theme.spacing.xs : 6, borderRadius: theme.radius.sm, backgroundColor: c.cycleDataButtonFill, boxShadow: `0 2px 5px ${c.cycleDataButtonShadowColor}` },
    cycleDataLabel: { flexShrink: 1, fontSize: width < 360 ? theme.typography.caption - 1 : theme.forms.tagFontSize },
    todayControl: { alignSelf: "center", width: "64%", maxWidth: 320, minHeight: 28, marginTop: theme.spacing.xs, marginBottom: theme.spacing.sm, flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
    todayLine: { flex: 1, height: 1, backgroundColor: c.border },
    headerNotice: { flex: 1, minWidth: 0, textAlign: "center", fontStyle: "italic", fontSize: 11 },
    predictionNotice: { textAlign: "center", paddingBottom: theme.spacing.xs },
    calendar: {
      paddingHorizontal: 0,
      paddingTop: theme.spacing.xs,
      paddingBottom: theme.spacing.md,
    },
    calendarContent: { paddingBottom: theme.spacing.xs },
    gridContent: { marginHorizontal: theme.spacing.md },
    agenda: { paddingTop: theme.spacing.xs, paddingHorizontal: theme.spacing.md },
    verse: {
      flexDirection: "row",
      alignItems: "flex-start",
      marginTop: theme.spacing.md,
      gap: theme.spacing.xs,
      padding: width < 400 ? theme.spacing.sm + theme.frame.inset : theme.spacing.md + theme.frame.inset,
    },
    verseLily: {
      position: "absolute",
      bottom: theme.frame.inset,
      left: theme.frame.inset,
      width: width < 400 ? 27 : 38,
      height: width < 400 ? 62 : 87,
    },
    verseCross: { width: width < 400 ? 26 : 45, height: width < 400 ? 39 : 68 },
    verseCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs, paddingBottom: theme.spacing.md },
    verseTitle: { ...g.heading, fontSize: width < 400 ? 24 : 32 },
    verseText: {
      ...g.body,
      fontFamily: theme.fonts.heading,
      fontSize: width < 400 ? 18 : 22,
      lineHeight: width < 400 ? 22 : 27,
    },
    verseIllustration: { alignSelf: "flex-end", gap: theme.spacing.xs },
  });
};
