import AsyncStorage from "@react-native-async-storage/async-storage";
import { CalendarAgenda } from "@/components/CalendarAgenda";
import { useAuth } from "@/src/providers/AuthProvider";
import { SymbolView } from "expo-symbols";
import {
  CalendarGrid,
  CalendarLegend,
  MonthNavigation,
} from "@/components/CalendarGrid";
import { CalendarSwipeArea } from "@/components/CalendarSwipeArea";
import { CalendarSyncNotice } from "@/components/CalendarSyncNotice";
import { useCycleData } from "@/components/CycleDataProvider";
import {
  DailyVerseReference,
  VerseIconButton,
  VersePopup,
} from "@/components/DailyVerse";
import { DayEditor } from "@/components/DayEditor";
import { DailyReflection } from "@/components/DailyReflection";
import { EditSheet } from "@/components/EditSheet";
import {
  brandCrossArtwork,
  gothicCrossArtwork,
  CardContour,
  CalendarArtwork,
  monthFlourishWidth,
  OrnamentalDivider,
  openBibleArtwork,
  gothicBibleArtwork,
  verseRailArtwork,
} from "@/components/DecorativeFrame";
import { FaithBackdrop } from "@/components/FaithBackdrop";
import { GothicMoonlight } from "@/components/GothicMoonlight";
import { FreeAccessNotice } from "@/components/FreeAccessNotice";
import { JournalBook, JournalIconButton } from "@/components/JournalBook";
import { JumpToDateModal } from "@/components/JumpToDateModal";
import { panelTitles, type PrimaryPanel } from "@/components/PrimaryPanels";
import { MenuButton, usePrimaryPanel } from "@/components/SideMenu";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";
import { useToday } from "@/components/useToday";
import { createGlobalStyles, type Theme } from "@/constants/Theme";
import { dateKey, parseDate, type JournalEntry } from "@/utils/cycle";
import { dailyVerse } from "@/utils/faith";
import { cycleTimeline, cycleViewRange } from "@/utils/cycleModel";
import { ChapelArtworkCard } from "@/components/ChapelArtworkCard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

const calendarViews = ["month", "agenda", "cycle"] as const;
const calendarViewLabels = { month: "Month", cycle: "Cycle", agenda: "Day-by-day" };
type CalendarView = (typeof calendarViews)[number];
type Editor = { type: "day"; day: string; field?: keyof JournalEntry } | null;
export default function HomeScreen() {
  const { name, theme, styles: g } = useAppTheme();
  const crossArtwork = name === "sanctuary" ? gothicCrossArtwork : brandCrossArtwork;
  const openPanel = usePrimaryPanel();
  const { panel } = useLocalSearchParams<{ panel?: string }>();
  useEffect(() => {
    if (panel && Object.prototype.hasOwnProperty.call(panelTitles, panel)) {
      openPanel(panel as PrimaryPanel);
      router.setParams({ panel: undefined });
    }
  }, [panel, openPanel]);
  const { data, ready, error, retry, onboarding, blockedChanges, blockedReviews } = useCycleData();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [viewport, setViewport] = useState({
    width: window.width,
    height: window.height - insets.top,
  });
  const s = useMemo(
    () => createStyles(theme, viewport.width),
    [theme, viewport.width],
  );
  const [calendarOffset, setCalendarOffset] = useState<{ x: number; y: number } | null>(null);
  const moonlightInset = Math.max(0, (viewport.width - theme.layout.maxWidth) / 2);
  const moonlightHeight = Math.max(viewport.height, viewport.width * 0.8);
  const onCalendarLayout = ({ nativeEvent: { layout: { x, y } } }: LayoutChangeEvent) => {
    setCalendarOffset(current => current?.x === x && current.y === y ? current : { x, y });
  };
  const calendarMoonlight = name === "sanctuary" && calendarOffset && (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: theme.radius.card }]}>
      <GothicMoonlight width={viewport.width} height={moonlightHeight} x={moonlightInset + calendarOffset.x} y={calendarOffset.y} />
    </View>
  );
  const today = useToday();
  const [month, setMonth] = useState(() => {
    const date = parseDate(today);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const { profile } = useAuth();
  const preferenceKey = profile?.sub ? `crimson:calendar-view:${profile.sub}` : undefined;
  const [view, setView] = useState<CalendarView>("month");
  const [defaultView, setDefaultView] = useState<CalendarView>("month");
  const [expanded, setExpanded] = useState(false);
  const [preferenceError, setPreferenceError] = useState(false);
  const [focus, setFocus] = useState(() => parseDate(today));
  useEffect(() => {
    if (!preferenceKey) return;
    let active = true;
    void AsyncStorage.getItem(preferenceKey).then((saved) => {
      if (active && calendarViews.some((option) => option === saved)) {
        setDefaultView(saved as CalendarView);
        setView((current) => current === "month" ? saved as CalendarView : current);
      }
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
      setDefaultView(option);
    } catch {
      setPreferenceError(true);
    } finally {
      savingDefault.current = false;
    }
  };
  const [selected, setSelected] = useState<string>();
  const [journalPage, setJournalPage] = useState<{ day: string; review?: boolean }>();
  const [reflectionDay, setReflectionDay] = useState<string>();
  const [verseOpen, setVerseOpen] = useState(false);
  const timeline = useMemo(
    () => cycleTimeline(data, onboarding, today, month),
    [data, onboarding, today, month],
  );
  const predictions = timeline.predicted;
  const [editor, setEditor] = useState<Editor>(null);
  const editorSettings = view === "cycle"
    ? cycleViewRange(data, onboarding, today, focus)?.forecastSettings ?? onboarding
    : onboarding;
  const editorTimeline = editor && (editorSettings !== onboarding || !editor.day.startsWith(dateKey(month).slice(0, 7)))
    ? cycleTimeline(data, editorSettings, today, parseDate(editor.day))
    : timeline;
  const [jumpOpen, setJumpOpen] = useState(false);
  const rows = Math.ceil(
    (month.getDay() +
      new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) /
      7,
  );
  const calendarHeight = Math.min(
    viewport.height * 0.75,
    viewport.height - theme.calendar.headerHeight - theme.spacing.lg,
  );
  const rowHeight = Math.max(
    theme.calendar.minRowHeight,
    Math.min(
      viewport.width < 400 ? 54 : viewport.width < 545 ? 62 : theme.calendar.maxRowHeight,
      Math.floor((calendarHeight - theme.calendar.chromeHeight) / rows),
    ),
  );
  const openDay = (day: string, field?: keyof JournalEntry) => {
    setSelected(day);
    setEditor({ type: "day", day, field });
  };
  const changeMonth = (value: Date) => {
    setFocus(value);
    setMonth(new Date(value.getFullYear(), value.getMonth(), 1));
    setSelected(undefined);
  };
  const todayDate = parseDate(today);
  const monthsAhead = (month.getFullYear() - todayDate.getFullYear()) * 12 + month.getMonth() - todayDate.getMonth();
  const cardWidth = Math.min(viewport.width, theme.layout.maxWidth) - theme.spacing.sm * 2;
  const compactHeader = cardWidth < 400;
  const calendarHeaderInset = theme.spacing.lg;
  const titleInset = compactHeader ? Math.ceil(calendarHeaderInset * 0.7) : calendarHeaderInset;
  const monthLabelLength = month.toLocaleDateString("en-US", { month: "long", year: "numeric" }).length;
  const arrowWidth = compactHeader ? theme.layout.touchTarget - 8 : theme.layout.touchTarget;
  const flourishWidth = compactHeader ? monthFlourishWidth.compact : monthFlourishWidth.regular;
  const availableMonthWidth = cardWidth - titleInset * 2 - arrowWidth * 2 - flourishWidth * 2 - 10;
  const monthTitleSize = Math.min(
    compactHeader ? theme.calendar.homeMonthMediumFontSize : theme.calendar.homeMonthFontSize,
    Math.max(15, Math.floor(availableMonthWidth / (monthLabelLength * 0.52))),
  );
  const bibleWidth = Math.min(188, Math.round(cardWidth * 0.29));
  const returnToToday = (
    <Pressable accessibilityRole="button" accessibilityLabel="Return to current month" onPress={() => changeMonth(todayDate)} style={s.todayControl}>
      <View style={s.todayLine} />
      <Text style={g.caption}>↺ Today</Text>
      <View style={s.todayLine} />
    </Pressable>
  );
  const calendarHeader = (
    <>
      <MonthNavigation
        month={month}
        onChange={changeMonth}
        onTitlePress={() => setJumpOpen(true)}
        headerActions={{
          compact: compactHeader,
          titleSize: monthTitleSize,
          actionInset: calendarHeaderInset,
          titleInset,
          leading: (
            <Pressable accessibilityRole="button" accessibilityLabel="Calendar view options" accessibilityState={{ expanded }} onPress={() => setExpanded((value) => !value)} style={s.calendarIcon}>
              <SymbolView name={{ ios: "calendar.day.timeline.left", android: "event_note", web: "event_note" }} size={22} tintColor={theme.colors.rose} />
            </Pressable>
          ),
          trailing: (
            <Pressable accessibilityRole="button" accessibilityLabel="Cycle data settings" onPress={() => openPanel("settings")} hitSlop={{ top: 6, bottom: 6 }} style={s.cycleDataAction}>
              <Text numberOfLines={1} style={[g.tagText, s.cycleDataLabel]}>Cycle data</Text>
              <SymbolView name={{ ios: "gearshape", android: "settings", web: "settings" }} size={16} tintColor={theme.colors.rose} />
            </Pressable>
          ),
        }}
      />
      {returnToToday}
      {monthsAhead >= 3 && !!timeline.projectedStarts.length && (
        <Text style={[g.caption, s.predictionNotice]}>Predictions may be less accurate the farther ahead you look.</Text>
      )}
    </>
  );
  if (journalPage) return <JournalBook key={journalPage.day} initialDay={journalPage.day}
    openForReview={journalPage.review} onClose={() => setJournalPage(undefined)} />;
  return (
    <SafeAreaView style={g.screen} edges={["top"]}>
      {name !== "grace" && <FaithBackdrop />}
      <View
        style={{ flex: 1 }}
        onLayout={({ nativeEvent: { layout } }) =>
          setViewport((previous) =>
            previous.width === layout.width && previous.height === layout.height
              ? previous
              : { width: layout.width, height: layout.height },
          )
        }
      >
        <ScrollView
          contentContainerStyle={[g.content, s.content]}
          showsVerticalScrollIndicator={false}
        >
          {name === "sanctuary" && (
            <GothicMoonlight width={viewport.width} height={moonlightHeight} x={moonlightInset} />
          )}
          <View style={s.header}>
            <MenuButton />

            <View style={s.brandGroup}>
              <View style={s.brandShadow}>
                {Platform.OS === "ios" && <Image accessible={false} source={crossArtwork} resizeMode="contain" style={[s.brandCross, s.brandShadowFallback]} />}
                <Image accessible={false} source={crossArtwork} resizeMode="contain" style={s.brandCross} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={s.brand}>
                  Crimson Rhythm
                </Text>
                <DailyVerseReference day={today} onRead={() => setVerseOpen(true)} />
              </View>
            </View>
            <JournalIconButton onPress={() => setJournalPage({ day: today })} />
            <VerseIconButton onPress={() => setVerseOpen(true)} />
          </View>
          {!ready ? (
            <View style={g.card}>
              <Text accessibilityLiveRegion="polite" style={g.body}>
                {error
                  ? "Could not retrieve your calendar. Please try again."
                  : "Loading your calendar…"}
              </Text>
              {error && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    void retry();
                  }}
                  style={g.button}
                >
                  <Text style={g.buttonText}>Try again</Text>
                </Pressable>
              )}
            </View>
          ) : (
            <>
              <FreeAccessNotice />
              <CalendarSyncNotice keys={blockedChanges} dates={blockedReviews} onReview={(date, editor) => {
                if (editor === "journal") setJournalPage({ day: date, review: true });
                else if (editor === "reflection") setReflectionDay(date);
                else openDay(date);
              }} onReviewSettings={() => openPanel("settings")} />
              {expanded && (
                <View style={[g.card, s.optionsPanel]}>
                  <View style={s.optionsInner}>
                    <View style={s.optionsTitle}>
                      <Image accessible={false} source={require("../../../assets/images/view-options-accent.png")} resizeMode="stretch" style={s.titleAccent} />
                      <Text accessibilityRole="header" style={s.optionsHeading}>View Options</Text>
                      <Image accessible={false} source={require("../../../assets/images/view-options-accent.png")} resizeMode="stretch" style={[s.titleAccent, { transform: [{ scaleX: -1 }] }]} />
                      <Pressable accessibilityRole="button" accessibilityLabel="Close view options"
                        hitSlop={6} onPress={() => setExpanded(false)} style={s.closeViewOptions}>
                        <Text style={[g.label, s.optionsText]}>×</Text>
                      </Pressable>
                    </View>
                    <View style={s.optionsPicker}>
                      <View style={s.viewTabs}>
                        {calendarViews.map((option) => (
                          <View key={option} style={[s.viewTab, view === option && s.activeView]}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: view === option }}
                              accessibilityLabel={`${calendarViewLabels[option]}${defaultView === option ? ", default view" : ""}`}
                              accessibilityActions={[{ name: "setDefault", label: "Set as default" }]}
                              onAccessibilityAction={({ nativeEvent }) => {
                                if (nativeEvent.actionName === "setDefault") void saveDefaultView(option);
                              }}
                              onPress={() => {
                                if (option === "cycle" && selected) setFocus(parseDate(selected));
                                setView(option);
                              }}
                              onLongPress={() => void saveDefaultView(option)}
                              style={s.viewTabSelect}
                            >
                              <Text style={[g.tagText, s.optionsText]}>{calendarViewLabels[option]}</Text>
                              {defaultView === option && (
                                <View style={s.defaultView}>
                                  <SymbolView name={{ ios: "bookmark.fill", android: "bookmark", web: "bookmark" }} size={12} tintColor={theme.colors.viewOptions.action} />
                                  <Text style={[g.caption, s.optionsText, { fontStyle: "italic" }]}>Default</Text>
                                </View>
                              )}
                            </Pressable>
                            {preferenceKey && view === option && defaultView !== option && (
                              <Pressable
                                accessibilityRole="button"
                                onPress={() => { void saveDefaultView(option); }}
                                style={s.setDefaultAction}
                              >
                                <Text style={s.setDefaultLabel}>Set as default</Text>
                              </Pressable>
                            )}
                          </View>
                        ))}
                      </View>
                    </View>
                    {preferenceError && <Text accessibilityRole="alert" style={g.errorText}>Could not save your default view.</Text>}
                  </View>
                </View>
              )}
              {view === "month" ? <CalendarSwipeArea
                onPrevious={() =>
                  changeMonth(
                    new Date(month.getFullYear(), month.getMonth() - 1, 1),
                  )
                }
                onNext={() =>
                  changeMonth(
                    new Date(month.getFullYear(), month.getMonth() + 1, 1),
                  )
                }
              >
                <View style={[g.card, g.framedCard, s.calendar]} onLayout={name === "sanctuary" ? onCalendarLayout : undefined}>
                  <CardContour />
                  <CalendarArtwork />
                  {calendarMoonlight}
                  <Pressable accessibilityRole="button" accessibilityLabel="Jump to date" onPress={() => setJumpOpen(true)} style={StyleSheet.absoluteFill} />
                  <View pointerEvents="box-none" style={s.calendarContent}>
                    {calendarHeader}
                    <View style={s.gridContent}>
                      <CalendarGrid
                        month={month}
                        today={today}
                        days={data.days}
                        predictedDays={predictions}
                        pendingDays={data.pendingDays}
                        phaseDays={timeline.phases}
                        lutealProgress={timeline.lutealProgress}
                        observations={data.observations}
                        selected={selected}
                        rowHeight={rowHeight}
                        historicalBefore={timeline.anchor}
                        onBlankPress={() => setJumpOpen(true)}
                        onSelect={(day) => openDay(day)}
                      />
                    </View>
                    <OrnamentalDivider />
                    <CalendarLegend />
                  </View>
                </View>
              </CalendarSwipeArea> : (
                <View style={[g.card, g.framedCard, s.agenda]} onLayout={name === "sanctuary" ? onCalendarLayout : undefined}>
                  <CardContour />
                  {calendarMoonlight}
                  {calendarHeader}
                  <CalendarAgenda mode={view} focus={focus} today={today} data={data} settings={onboarding} onSelect={openDay} onNavigate={changeMonth} />
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Read today’s verse"
                onPress={() => setVerseOpen(true)}
                style={[g.card, g.framedCard, s.verse]}
              >
                <CardContour />
                <Image accessible={false} source={verseRailArtwork} resizeMode="contain" style={s.verseLily} />
                <Image accessible={false} source={crossArtwork} resizeMode="contain" style={s.verseCross} />
                <View style={s.verseCopy}>
                  <Text style={s.verseTitle}>Today’s verse</Text>
                  <Text style={s.verseText}>{dailyVerse(today).text}</Text>
                  <Text style={g.scriptureReference}>{dailyVerse(today).reference} · KJV</Text>
                </View>
                <View style={[s.verseIllustration, { width: bibleWidth }]}>
                  <Image accessible={false} source={theme.decoration === "celestial" ? gothicBibleArtwork : openBibleArtwork} resizeMode="contain" style={{ width: bibleWidth, height: Math.round(bibleWidth * 1136 / 1385), borderRadius: Math.max(0, theme.radius.card - theme.frame.inset) }} />
                </View>
              </Pressable>
              <View style={{ marginTop: theme.spacing.md }}>
                <ChapelArtworkCard width={cardWidth} />
              </View>
            </>
          )}
        </ScrollView>
      </View>
      <JumpToDateModal
        key={jumpOpen ? dateKey(month) : "closed"}
        visible={jumpOpen}
        initial={month}
        onClose={() => setJumpOpen(false)}
        onJump={changeMonth}
      />
      {verseOpen && (
        <VersePopup day={today} onClose={() => setVerseOpen(false)} />
      )}

      {reflectionDay && (
        <EditSheet title={`Reflection · ${reflectionDay}`} onClose={() => setReflectionDay(undefined)}>
          <DailyReflection day={reflectionDay} />
        </EditSheet>
      )}
      {editor?.type === "day" && (
        <DayEditor
          key={editor.day}
          day={editor.day}
          predictedKind={editorTimeline.predicted[editor.day]}
          predictionWindow={editorTimeline.windows[editor.day]}
          initialField={editor.field}
          onClose={() => setEditor(null)}
        />
      )}
    </SafeAreaView>
  );
}
const createStyles = (theme: Theme, width: number) => {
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
    brandShadowFallback: { position: "absolute", top: 1, left: 0, tintColor: c.crossShadow ?? c.cardShadow },
    brandShadow: { filter: Platform.OS === "web"
      ? `drop-shadow(0px 1px 1.5px ${c.crossShadow ?? c.cardShadow})`
      : Platform.OS === "android" && Number(Platform.Version) >= 31
        ? [{ dropShadow: { offsetX: 0, offsetY: 1, standardDeviation: 1.5, color: c.crossShadow ?? c.cardShadow } }]
        : undefined },
    brand: {
      fontFamily: theme.fonts.heading,
      fontSize: brandSize,
      lineHeight: brandSize + 3,
      letterSpacing: -0.4,
      color: c.onBackground,
      minWidth: 0,
      flexShrink: 1,
    },
    optionsPanel: { padding: 4, marginBottom: theme.spacing.sm, backgroundColor: c.viewOptions.background, borderColor: c.viewOptions.border },
    optionsInner: { padding: theme.spacing.sm, gap: theme.spacing.md, borderWidth: 1, borderColor: c.viewOptions.border, borderRadius: theme.radius.card - 4 },
    closeViewOptions: { position: "absolute", right: 0, top: 0, minWidth: 30, minHeight: 32, alignItems: "center", justifyContent: "center" },
    optionsTitle: { minHeight: 32, paddingHorizontal: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
    optionsHeading: { ...g.heading, color: c.viewOptions.text, fontSize: 22, fontStyle: "italic", textAlign: "center" },
    titleAccent: { flex: 1, maxWidth: 135, height: 12 },
    optionsPicker: { position: "relative", zIndex: 1 },
    viewTabs: { flexDirection: "row", borderWidth: 1, borderColor: c.viewOptions.border, borderRadius: theme.radius.sm },
    viewTab: { flex: 1, gap: 2, minHeight: 54, paddingHorizontal: 2, alignItems: "center", justifyContent: "center" },
    activeView: { backgroundColor: c.viewOptions.selected, borderRadius: theme.radius.sm },
    defaultView: { flexDirection: "row", alignItems: "center", gap: 4 },
    viewTabSelect: { width: "100%", minHeight: theme.layout.touchTarget, alignItems: "center", justifyContent: "center", gap: 2 },
    optionsText: { color: c.viewOptions.text },
    setDefaultAction: { maxWidth: "100%", minHeight: theme.layout.touchTarget, alignItems: "center", justifyContent: "center" },
    setDefaultLabel: { paddingHorizontal: 5, paddingVertical: 3, borderWidth: 1, borderColor: c.viewOptions.actionBorder, borderRadius: theme.radius.sm, color: c.viewOptions.action, fontSize: 11, textAlign: "center" },
    calendarIcon: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    cycleDataAction: { flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing.xs, minHeight: 32, paddingHorizontal: width < 360 ? theme.spacing.xs : 6, borderWidth: 1, borderColor: c.border, borderRadius: theme.radius.sm, backgroundColor: c.roseWash },
    cycleDataLabel: { flexShrink: 1, fontSize: width < 360 ? theme.typography.caption - 1 : theme.forms.tagFontSize },
    todayControl: { alignSelf: "center", width: "64%", maxWidth: 320, minHeight: 28, flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
    todayLine: { flex: 1, height: 1, backgroundColor: c.border },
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
