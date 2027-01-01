import { Platform, StyleSheet } from 'react-native';

type ThemeFrame = {
  mode: 'none' | 'single' | 'double';
  inset: number;
  stroke: number;
  outerInset: number;
  outerStroke: number;
  cardStroke: number;
};

// Layout and typography are shared. Each palette independently implements this contract.
export const designTokens = {
  fonts: { mono: 'SpaceMono', heading: 'CormorantGaramond', body: Platform.select({ ios: 'System', android: 'sans-serif', default: 'sans-serif' }) },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  auth: { maxWidth: 440, buttonHeight: 50, buttonRadius: 12, buttonGap: 12 },
  radius: { xs: 4, sm: 12, md: 16, lg: 22, calendarDay: 10, card: 26, pill: 100 },
  frame: { mode: 'single', inset: 6, stroke: 0.75, outerInset: 1, outerStroke: 1, cardStroke: 1 } as ThemeFrame,
  typography: { label: 14, caption: 12, sectionHeading: 25 },
  opacity: { disabled: 0.45 },
  layout: { maxWidth: 720, gutter: 16, touchTarget: 44, tabBarHeight: 68 },
  forms: { choiceMinHeight: 104, flowerSize: 52, noteMinHeight: 100, tagFontSize: 13 },
  calendar: { minRowHeight: 35, maxRowHeight: 80, defaultRowHeight: 60, dayMaxWidth: 56, dayFontSize: 21, compactDayFontSize: 17, monthFontSize: 34, homeMonthFontSize: 46, homeMonthMediumFontSize: 36, chromeHeight: 180, headerHeight: 52, checkinHeight: 120, predictedPeriodOutlineWidth: 1.3 },
};
export type FlowColors = { spotting: string; light: string; normal: string; heavy: string };
export type ThemeColors = {
  entryPastSurface: string; entryFutureSurface: string; moodFlowerFill: string;
  calendarEstimatedOvulation: string; calendarHistoricalOvulation: string;
  calendarLutealMoon: string; legendEstimatedLutealMoon: string;
  calendarPeriodFlow: FlowColors; calendarHistoricalPeriodFlow: FlowColors; calendarHistoricalPeriod: string;
  otherBleedingFlow: FlowColors; agendaOtherBleedingFlow: FlowColors;
  primaryAction: string; primaryActionGradientEnd: string; primaryActionText: string;
  danger: string; dangerEnd: string; onDanger: string;
  viewOptions: { background?: string; border: string; text: string; selected: string; action: string; actionBorder: string };
  authCardSurface: string;
  cycleDataButtonShadowColor: string; cycleDataButtonFill: string;
  agendaDayDivider: string; agendaEntryDivider: string;
  background: string; surface: string; calendarSurface: string; calendarEdge: string; calendarInterior: string; text: string; muted: string; placeholder: string;
  crossShadow?: string; calendarPeriod: string; predictedPeriod: string; predictedPeriodOutline: string; calendarFertile: string; fertileMucusOutline: string; calendarInk: string; selectedDateOutline: string; calendarFollicular: string; symptomChipFill: string; symptomSelectedFill?: string; calendarLuteal: string;
  today: string; checkInBleedingAccent: string; overlay: string;
  onBackground: string; mutedOnBackground: string; accentOnBackground: string;
  calendarActionFill: string; calendarActionText: string; rose: string; roseSoft: string; roseWash: string; symptomMoodFill: string; sage: string; olive: string;
  onPeriod: string; onFertile: string; mutedOnFertile: string;
  border: string; backgroundBorder: string; white: string; shadow: string; cardShadow: string;
  botanicalBorder: string; botanicalCenter: string;
  frameGold: string; cardHalo: string; backgroundLight: string; backgroundDeep: string; backgroundTopTint: string;
};
export type Theme = Omit<typeof designTokens, 'fonts'> & { fonts: { heading: string; body: string | undefined; mono: string; journal: string }; } & { colors: ThemeColors; statusBar: 'light' | 'dark'; decoration: 'none' | 'celestial' | 'botanical' };
function defineTheme(colors: ThemeColors, statusBar: Theme['statusBar'], decoration: Theme['decoration'] = 'none', fonts: Theme['fonts'] = { ...designTokens.fonts, journal: 'CormorantGaramond' }, frame = designTokens.frame): Theme {
  return { ...designTokens, fonts, frame, colors, statusBar, decoration };
}
export const themes = {
  grace: defineTheme({
    primaryAction: '#a51b37', primaryActionGradientEnd: '#9D3348', primaryActionText: '#FFF7F0',
    danger: '#8B2332', dangerEnd: '#9E3A45', onDanger: '#FFF7F0',
    viewOptions: { border: '#cd8679', text: '#4a101d', selected: '#de9090', action: '#470e0b', actionBorder: '#D99D90' },
    authCardSurface: '#FFF7F0', cycleDataButtonShadowColor: '#b47064', cycleDataButtonFill: '#eeaa9e', agendaDayDivider: '#C69C97', agendaEntryDivider: '#DFB9B4',
    background: '#f6a5a4', surface: '#ffbaba', calendarSurface: '#ffe4c8', calendarEdge: '#d30a0a', calendarInterior: '#ffbaba', text: '#4a101d', muted: '#351310', placeholder: '#A4867B',
    calendarFollicular: '#ffe4e0', symptomChipFill: 'transparent', calendarLuteal: '#c4c4c4',
    calendarPeriod: 'rgb(189, 44, 63)', predictedPeriod: '#ffa8b2', predictedPeriodOutline: '#B65B72', calendarFertile: '#70b382', fertileMucusOutline: '#395a42', calendarInk: '#4a0e0a', selectedDateOutline: '#692230', today: '#9A763A', checkInBleedingAccent: '#6E2635', overlay: '#422E2866',
    onBackground: '#280005', mutedOnBackground: '#71534B', accentOnBackground: '#ff7d69',
    calendarActionFill: '#f7beb9', calendarActionText: '#59232F', rose: '#4a101d', roseSoft: '#c86d6f', roseWash: '#e49494', symptomMoodFill: '#DDAAAF', sage: '#CCD7B9', olive: '#7D8967',
    onPeriod: '#ffffff', onFertile: '#ffffff', mutedOnFertile: '#71534B',
    border: '#ae6c61', backgroundBorder: '#E9C4B6', white: '#FFF7F1', shadow: '#816650', cardShadow: '#72130c',
    botanicalBorder: '#BAA18A', botanicalCenter: '#BC8C69', frameGold: '#96635b', cardHalo: '#E9BDB0', backgroundLight: 'rgb(255, 147, 147)', backgroundDeep: '#7f1c1c', backgroundTopTint: '#f6b1ad80',
    // Independent palette values; explicitly configured rather than mixed at runtime.
    entryPastSurface: '#F2C6BD', entryFutureSurface: '#EDB6AD',
    moodFlowerFill: '#B59490',
    calendarEstimatedOvulation: '#8ed7a2', calendarHistoricalOvulation: '#A0C690',
    calendarLutealMoon: '#a47772', legendEstimatedLutealMoon: '#C29B92',
    calendarPeriodFlow: { spotting: '#f8647b', light: '#d9344d', normal: '#af1f35', heavy: '#750d1d' },
    calendarHistoricalPeriodFlow: { spotting: '#C39480', light: '#BF8775', normal: '#BC796A', heavy: '#AE7564' },
    calendarHistoricalPeriod: '#BC796A',
    otherBleedingFlow: { spotting: '#D6BABB', light: '#B78D92', normal: '#8F5560', heavy: '#6E2635' },
    agendaOtherBleedingFlow: { spotting: '#F2C0C6', light: '#E897A6', normal: '#DB647E', heavy: '#D0395C' },
  }, 'dark', 'botanical', { ...designTokens.fonts, journal: 'CormorantGaramond' }, { mode: 'double', inset: 6, stroke: 0.75, outerInset: 1, outerStroke: 1, cardStroke: 1 }),
  burgundy: defineTheme({
    primaryAction: '#842438', primaryActionGradientEnd: '#9F2838', primaryActionText: '#FFF7F0',
    danger: '#8E1D30', dangerEnd: '#A22638', onDanger: '#FFF3DC',
    viewOptions: { border: '#DDC8AC', text: '#35171C', selected: '#F4E4CB', action: '#842438', actionBorder: '#BA9B70' },
    authCardSurface: '#F8EBD5', cycleDataButtonShadowColor: '#21080D48', cycleDataButtonFill: '#F8EBD5', agendaDayDivider: '#B6A28B', agendaEntryDivider: '#D8C4A9',
    background: '#380808', surface: '#F8EBD5', calendarSurface: '#FFF0DA', calendarEdge: '#7c4200', calendarInterior: '#fce7c5', text: '#35171C', muted: '#593B30', placeholder: '#947D70',
    calendarFollicular: '#F5E7D4', symptomChipFill: 'transparent', calendarLuteal: '#E2CCB0',
    calendarPeriod: 'rgb(249, 52, 52)', predictedPeriod: '#ffcac3', predictedPeriodOutline: '#ffc4b9', calendarFertile: '#b9e09f', fertileMucusOutline: '#648B46', calendarInk: '#35171C', selectedDateOutline: '#35171C', today: '#A57723', checkInBleedingAccent: '#842438', overlay: '#35171C80',
    onBackground: '#e9d5b2', mutedOnBackground: '#EBC677', accentOnBackground: '#EBC677',
    calendarActionFill: '#E8A0AD', calendarActionText: '#4F1725', rose: '#9F2838', roseSoft: '#A92D3C', roseWash: '#F4E4CB', symptomMoodFill: '#EDC9C2', sage: '#4C603B', olive: '#78804A',
    onPeriod: '#FFF3DC', onFertile: '#FFF3DC', mutedOnFertile: '#F4E4CB',
    border: '#DDC8AC', backgroundBorder: '#795640', white: '#FFF3DC', shadow: '#21080D', cardShadow: '#ffb564',
    botanicalBorder: '#DDC8AC', botanicalCenter: '#EBC677', frameGold: '#BA9B70', cardHalo: '#70414B', backgroundLight: '#51202B', backgroundDeep: '#3D1018', backgroundTopTint: 'transparent',
    // Independent palette values, frozen from the former color calculations.
    entryPastSurface: '#F7E9D2', entryFutureSurface: '#F2E3CC',
    moodFlowerFill: '#F4E4CB',
    calendarEstimatedOvulation: '#C0E2A5', calendarHistoricalOvulation: '#B8D89A',
    calendarLutealMoon: '#A58D7C', legendEstimatedLutealMoon: '#AF9889',
    calendarPeriodFlow: { spotting: '#FDBEBB', light: '#FC9492', normal: '#FA605F', heavy: '#F93434' },
    calendarHistoricalPeriodFlow: { spotting: '#C9A187', light: '#C9947A', normal: '#C8846B', heavy: '#C8775E' },
    calendarHistoricalPeriod: '#C8775E',
    otherBleedingFlow: { spotting: '#DDBABC', light: '#C28C94', normal: '#A05462', heavy: '#842438' },
    agendaOtherBleedingFlow: { spotting: '#FDBEBB', light: '#FC9492', normal: '#FA605F', heavy: '#F93434' },
  }, 'light', 'none', { heading: 'CormorantGaramond', body: designTokens.fonts.body, mono: designTokens.fonts.mono, journal: 'SpaceMono' }, { mode: 'single', inset: 6, stroke: 0.75, outerInset: 1, outerStroke: 1, cardStroke: 1 }),
  sanctuary: defineTheme({
    primaryAction: '#4B3044', primaryActionGradientEnd: '#634459', primaryActionText: '#F4EAE1',
    danger: '#E4A0AD', dangerEnd: '#D58C9E', onDanger: '#29121E',
    viewOptions: { border: '#796675', text: '#d9d9d9', selected: '#3D2A3B', action: '#F0D3FF', actionBorder: '#796675' },
    authCardSurface: '#151019', cycleDataButtonShadowColor: '#080609A0', cycleDataButtonFill: '#151019', agendaDayDivider: '#796675', agendaEntryDivider: '#4A3B4D',
    background: '#151019', surface: '#151019', calendarSurface: '#291F2B', calendarEdge: '#3C2D3B', calendarInterior: '#130f1b', text: '#d9d9d9', muted: '#C9AEC6', placeholder: '#B9A0B7',
    calendarFollicular: '#443c53', symptomChipFill: 'transparent', symptomSelectedFill: '#593849', calendarLuteal: '#594451',
    crossShadow: '#422344', calendarPeriod: 'rgb(145, 0, 41)', predictedPeriod: '#a56477', predictedPeriodOutline: '#E4A0AD', calendarFertile: 'rgb(125, 174, 85)', fertileMucusOutline: '#D0E9B3', calendarInk: '#ffeaf8', selectedDateOutline: '#ffc2ea',
    today: '#D6BAA3', checkInBleedingAccent: '#ffdaea', overlay: '#0B080DD9',
    onBackground: '#ecd5c7', mutedOnBackground: '#C9AEC6', accentOnBackground: '#a4a3d6',
    calendarActionFill: '#4B3044', calendarActionText: '#F4EAE1', rose: '#f0d3ff', roseSoft: '#fc84c2', roseWash: '#3D2A3B', symptomMoodFill: '#623E56', sage: '#485244', olive: '#BAC4AB',
    onPeriod: '#d9d9d9', onFertile: '#ffffff', mutedOnFertile: '#394137',
    border: '#796675', backgroundBorder: '#594558', white: '#F6F0EA', shadow: '#080609', cardShadow: '#d7bef8',
    botanicalBorder: '#927D74', botanicalCenter: '#CDB19A', frameGold: '#eddbcc', cardHalo: '#44354A', backgroundLight: '#583b2e', backgroundDeep: '#151019', backgroundTopTint: 'transparent',
    // Independent palette values, frozen from the former color calculations.
    entryPastSurface: '#211823', entryFutureSurface: '#2B232D',
    moodFlowerFill: '#3D2A3B',
    calendarEstimatedOvulation: '#75A051', calendarHistoricalOvulation: '#82AB58',
    calendarLutealMoon: '#937E8B', legendEstimatedLutealMoon: '#847280',
    calendarPeriodFlow: { spotting: '#CE6377', light: '#AD3D5B', normal: '#910029', heavy: '#730224' },
    calendarHistoricalPeriodFlow: { spotting: '#BB8572', light: '#B17A6A', normal: '#A9685B', heavy: '#A06859' },
    calendarHistoricalPeriod: '#A9685B',
    otherBleedingFlow: { spotting: '#FFEDEE', light: '#FFE7ED', normal: '#FFE0EB', heavy: '#FFDAEA' },
    agendaOtherBleedingFlow: { spotting: '#E0B0B8', light: '#C87A8C', normal: '#AA3857', heavy: '#910029' },
  }, 'light', 'celestial', { heading: 'CormorantGaramond', body: designTokens.fonts.body, mono: designTokens.fonts.mono, journal: 'CormorantGaramond' }, { mode: 'double', inset: 4, stroke: 2, outerInset: 1, outerStroke: 1, cardStroke: 1 }),
};
export type ThemeName = keyof typeof themes;
// Adding a theme requires a palette above and a label here; selectors derive their options.
export const themeLabels: Record<ThemeName, string> = { grace: 'Grace & Bloom', burgundy: 'Peaceful Chapel', sanctuary: 'Gothic Sanctuary' };
const enabledThemeNames: readonly ThemeName[] = [
  'grace',
  // 'burgundy', // Peaceful Chapel is temporarily disabled.
  'sanctuary',
];
export const themeOptions = enabledThemeNames.map(id => ({ id, label: themeLabels[id] }));
export const defaultThemeName: ThemeName = 'grace';
export function resolveThemeName(value: unknown): ThemeName {
  return typeof value === 'string' && enabledThemeNames.some(name => name === value) ? value as ThemeName : defaultThemeName;
}
export const createGlobalStyles = (theme: Theme) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme === themes.grace ? 'transparent' : theme.colors.background },
  content: { width: '100%', maxWidth: theme.layout.maxWidth, alignSelf: 'center', padding: theme.layout.gutter, paddingBottom: theme.spacing.xl },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.card, padding: theme.spacing.lg, borderWidth: theme.frame.cardStroke, borderColor: theme.colors.border, boxShadow: theme === themes.grace ? `0 1px 31px ${theme.colors.cardShadow}70` : `0 3px 11px ${theme.colors.cardShadow}48` },
  pregnancyLog: { backgroundColor: theme.decoration === 'botanical' ? theme.colors.roseSoft : theme.colors.roseWash, padding: theme.spacing.lg, gap: 2, borderRadius: 0, borderWidth: 0 },
  framedCard: { backgroundColor: theme.colors.calendarInterior, borderWidth: 0 },
  cardContour: {
    position: 'absolute',
    top: theme.frame.inset,
    right: theme.frame.inset,
    bottom: theme.frame.inset,
    left: theme.frame.inset,
    borderRadius: Math.max(0, theme.radius.card - theme.frame.inset),
    borderWidth: theme.frame.stroke,
    borderColor: `${theme.colors.frameGold}55`,
  },
  cardOuterContour: {
    position: 'absolute',
    top: theme.frame.outerInset,
    right: theme.frame.outerInset,
    bottom: theme.frame.outerInset,
    left: theme.frame.outerInset,
    borderRadius: Math.max(0, theme.radius.card - theme.frame.outerInset),
    borderWidth: theme.frame.outerStroke,
    borderColor: `${theme.colors.frameGold}55`,
  },
  text: { fontFamily: theme.fonts.body, color: theme.colors.text },
  label: { fontFamily: theme.fonts.body, color: theme.colors.text, fontSize: theme.typography.label },
  caption: { fontFamily: theme.fonts.body, color: theme.colors.muted, fontSize: theme.typography.caption },
  scriptureReference: { fontFamily: theme.fonts.heading, color: theme.colors.onBackground, fontSize: 13, lineHeight: 17, letterSpacing: 1.5, textTransform: 'uppercase' },
  sectionHeading: { fontFamily: theme.fonts.heading, color: theme.colors.text, fontSize: theme.typography.sectionHeading },
  row: { flexDirection: 'row', gap: theme.spacing.sm },
  stack: { gap: theme.spacing.lg },
  calendarAction: { width: 108, backgroundColor: theme.colors.calendarActionFill, borderColor: theme.colors.calendarActionFill, borderRadius: theme.radius.sm },
  calendarActionText: { color: theme.colors.calendarActionText, fontFamily: theme.fonts.body, textAlign: 'center', fontSize: theme.typography.caption, fontWeight: '600' },
  heading: { fontFamily: theme.fonts.heading, color: theme.colors.text, fontSize: 34 },
  body: { fontFamily: theme.fonts.body, color: theme.colors.text, fontSize: 16, lineHeight: 24 },
  button: { backgroundColor: theme.colors.primaryAction, borderRadius: theme.radius.sm, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  buttonText: { color: theme.colors.primaryActionText, fontSize: 17, fontFamily: theme.fonts.body },
  fieldOption: { flexGrow: 1, minHeight: theme.layout.touchTarget, backgroundColor: theme.colors.surface, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  fieldAction: { minHeight: theme.layout.touchTarget, alignItems: 'center', justifyContent: 'center', padding: theme.spacing.sm },
  fieldBorder: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm },
  input: { width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', padding: theme.spacing.md, minHeight: theme.layout.touchTarget, backgroundColor: theme.colors.surface, color: theme.colors.text, fontFamily: theme.fonts.body, fontSize: 16 },
  disabled: { opacity: theme.opacity.disabled },
  outlineButton: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm, minHeight: theme.layout.touchTarget, alignItems: 'center', justifyContent: 'center', padding: theme.spacing.sm },
  formSection: { gap: theme.spacing.sm },
  sectionRule: { minWidth: 0, flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  rule: { flex: 1, height: 1, backgroundColor: theme.colors.olive, opacity: 0.6 },
  encouragement: { backgroundColor: theme.colors.roseWash, borderRadius: theme.radius.sm, padding: theme.spacing.md, gap: theme.spacing.sm },
  eyebrow: { color: theme.colors.olive, fontFamily: theme.fonts.body, fontSize: 11, letterSpacing: 2, textTransform: 'uppercase' },
  dateHeading: { fontFamily: theme.fonts.heading, color: theme.colors.text, fontSize: 24, textAlign: 'center', flex: 1 },
  choiceTile: { flex: 1, minWidth: 80, minHeight: theme.forms.choiceMinHeight, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm, backgroundColor: theme.colors.surface, padding: theme.spacing.sm, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm },
  borderlessChoice: { minHeight: theme.layout.touchTarget, justifyContent: 'center', alignItems: 'center', backgroundColor: 'transparent' },
  choiceHighlight: { paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xs, borderRadius: theme.radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.xs },
  iconHighlight: { width: 38, height: 38, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  filledSelection: { backgroundColor: theme.colors.roseWash },
  fertileSelection: { backgroundColor: theme.colors.calendarFertile },
  symptomChip: { minWidth: 72, minHeight: theme.layout.touchTarget, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing.md, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.symptomChipFill },
  symptomChipSelected: { backgroundColor: theme.colors.symptomSelectedFill ?? theme.colors.roseSoft },
  choiceTileSelected: { backgroundColor: theme.colors.primaryAction, borderColor: theme.colors.primaryAction },
  choiceTileLabel: { fontFamily: theme.fonts.heading, fontSize: 22, color: theme.colors.text, textAlign: 'center' },
  tagRow: { flexDirection: 'row', justifyContent: 'space-evenly', flexWrap: 'wrap', gap: theme.spacing.sm },
  choiceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md, padding: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, borderRadius: theme.radius.sm, minHeight: theme.layout.touchTarget },
  tag: { flexGrow: 1, minHeight: theme.layout.touchTarget, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5 },
  tagSelected: { backgroundColor: theme.colors.roseWash, borderColor: theme.colors.primaryAction },
  tagText: { color: theme.colors.text, fontSize: theme.forms.tagFontSize, fontFamily: theme.fonts.body },
  moodChoice: { alignItems: 'center', justifyContent: 'center', minWidth: 55, minHeight: 82, gap: theme.spacing.xs, paddingVertical: theme.spacing.xs },
  moodLabel: { borderRadius: theme.radius.pill, paddingHorizontal: 6, paddingVertical: 2 },
  noteInput: { minHeight: theme.forms.noteMinHeight, textAlignVertical: 'top', fontFamily: theme.fonts.heading, fontSize: 20 },
  dropdown: { backgroundColor: theme.colors.surface, overflow: 'hidden' },
  dropdownTrigger: { minHeight: 48, padding: theme.spacing.md, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  dropdownOption: { padding: theme.spacing.md, minHeight: theme.layout.touchTarget },
  planOption: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, gap: theme.spacing.sm, backgroundColor: theme.colors.surface },
  themePopover: { marginTop: 12, marginBottom: 10, marginHorizontal: 2, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, padding: 9, boxShadow: `0 5px 14px ${theme.colors.shadow}2E` },
  themePopoverPointer: { position: 'absolute', top: -8, right: 25, width: 15, height: 15, transform: [{ rotate: '45deg' }], backgroundColor: theme.colors.surface, borderTopWidth: 1, borderLeftWidth: 1, borderColor: theme.colors.border },
  themePopoverOptions: { gap: 6, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface },
  themeOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 10, paddingVertical: 10, borderRadius: theme.radius.card, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: 'transparent' },
  themeOptionSelected: { backgroundColor: theme.colors.roseWash, borderColor: theme.colors.rose },
  themeSwatch: { width: 23, height: 23, borderRadius: theme.radius.pill, borderWidth: 1.5 },
  themeCheck: { width: 20, height: 20, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  panelContent: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 24, gap: 16 },
  authPage: { flexGrow: 1, justifyContent: 'center', padding: theme.layout.gutter, paddingVertical: theme.spacing.xl },
  authContainer: { width: '100%', maxWidth: theme.auth.maxWidth, alignSelf: 'center', gap: theme.spacing.sm },
  authCard: { backgroundColor: theme.colors.authCardSurface, gap: theme.spacing.md, padding: theme.spacing.lg },
  fieldFrame: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, minHeight: 48 },
  fieldFocused: { borderColor: theme.colors.primaryAction },
  fieldError: { borderColor: theme.colors.danger },
  fieldInput: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 12, color: theme.colors.text, fontSize: 16, fontFamily: theme.fonts.body },
  fieldAccessory: { minHeight: 44, minWidth: 48, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center' },
  errorText: { color: theme.colors.danger, fontSize: 13, lineHeight: 19 },
  textAction: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  linkText: { color: theme.colors.rose, textDecorationLine: 'underline', fontSize: 14 },
  authDivider: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: theme.colors.border },
  interactionFocus: { outlineColor: theme.colors.primaryAction, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 3 },
  buttonInteraction: { borderColor: theme.colors.rose, borderWidth: 2 },
  interactionHover: { borderColor: theme.colors.rose },
  authButton: { minHeight: theme.auth.buttonHeight, borderRadius: theme.auth.buttonRadius, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, justifyContent: 'center', paddingHorizontal: theme.spacing.md },
  authButtonPrimary: { backgroundColor: theme === themes.sanctuary ? theme.colors.primaryAction : theme.colors.rose, borderColor: theme.colors.rose },
  authButtonText: { color: theme.colors.text, fontFamily: theme.fonts.body, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  authButtonPrimaryText: { color: theme.colors.primaryActionText },
});

export const defaultTheme = themes[defaultThemeName];
export const defaultStyles = createGlobalStyles(defaultTheme);

export const entryMarkerTones = {
  past: { calendarPeriod: '#BEAA8E', calendarFertile: '#C8BBA5', checkInBleedingAccent: '#75614D', otherBleedingFlow: { spotting: '#D8CBC2', light: '#BAAB9E', normal: '#958372', heavy: '#75614D' } },
  future: { calendarPeriod: '#CDCDCD', calendarFertile: '#DDDDDD', checkInBleedingAccent: '#777777', otherBleedingFlow: { spotting: '#D9D1CD', light: '#BBB6B3', normal: '#969493', heavy: '#777777' } },
};
