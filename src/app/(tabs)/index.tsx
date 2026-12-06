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
import { useCycleData } from "@/components/CycleDataProvider";
import {
  DailyVerseReference,
  VerseIconButton,
  VersePopup,
} from "@/components/DailyVerse";
import { DayEditor } from "@/components/DayEditor";
import {
  DecorativeFrame,
  OrnamentalDivider,
  TitleFlourish,
} from "@/components/DecorativeFrame";
import { FaithBackdrop } from "@/components/FaithBackdrop";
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
import { cycleTimeline } from "@/utils/cycleModel";
import { IllustrationPlaceholder } from "@/components/IllustrationPlaceholder";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

const calendarViews = ["month", "cycle", "agenda"] as const;
const calendarViewLabels = { month: "Month", cycle: "Cycle", agenda: "Day-by-day" };
type CalendarView = (typeof calendarViews)[number];
type Editor = { type: "day"; day: string; field?: keyof JournalEntry } | null;
export default function HomeScreen() {
  const { theme, styles: g } = useAppTheme();
  const openPanel = usePrimaryPanel();
  const { panel } = useLocalSearchParams<{ panel?: string }>();
  useEffect(() => {
    if (panel && Object.prototype.hasOwnProperty.call(panelTitles, panel)) {
      openPanel(panel as PrimaryPanel);
      router.setParams({ panel: undefined });
    }
  }, [panel, openPanel]);
  const { data, ready, error, retry, onboarding } = useCycleData();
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
  const saveDefaultView = async () => {
    if (!preferenceKey) return;
    setPreferenceError(false);
    try {
      await AsyncStorage.setItem(preferenceKey, view);
      setDefaultView(view);
    } catch {
      setPreferenceError(true);
    }
  };
  const [selected, setSelected] = useState<string>();
  const [journalOpen, setJournalOpen] = useState(false);
  const [verseOpen, setVerseOpen] = useState(false);
  const timeline = useMemo(
    () => cycleTimeline(data, onboarding, today, month),
    [data, onboarding, today, month],
  );
  const predictions = timeline.predicted;
  const [editor, setEditor] = useState<Editor>(null);
  const editorTimeline = editor && !editor.day.startsWith(dateKey(month).slice(0, 7))
    ? cycleTimeline(data, onboarding, today, parseDate(editor.day))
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
      theme.calendar.maxRowHeight,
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
  return (
    <SafeAreaView style={g.screen} edges={["top"]}>
      <FaithBackdrop />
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
          <View style={s.header}>
            <MenuButton />

            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Image accessible={false} source={require("../../../assets/images/cross_xparent.png")} resizeMode="contain" style={{ width: 25, height: 34 }} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                style={s.brand}
              >
                Crimson Rhythm
              </Text>
              </View>
              <DailyVerseReference
                day={today}
                onRead={() => setVerseOpen(true)}
              />
            </View>
            <JournalIconButton onPress={() => setJournalOpen(true)} />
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
              {(expanded || view !== "month") && (
                <View style={[g.card, g.stack, view !== "month" && { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0, boxShadow: undefined }]}>
                  <View style={{ flexDirection: "row", borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm, overflow: "hidden" }}>
                    {calendarViews.map((option, i) => (
                      <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: view === option }} onPress={() => { setView(option); setExpanded(true); }} style={[s.viewTab, i > 0 && { borderLeftWidth: 1, borderLeftColor: theme.colors.border }, view === option && { backgroundColor: theme.colors.roseWash }]}>
                        <Text style={g.tagText}>{calendarViewLabels[option]}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                    <Pressable accessibilityRole="button" onPress={() => setJumpOpen(true)} style={s.viewTab}><Text style={g.tagText}>Jump to date</Text></Pressable>
                    <Pressable accessibilityRole="button" accessibilityState={{ disabled: defaultView === view }} disabled={defaultView === view} onPress={() => void saveDefaultView()} style={s.viewTab}>
                      <Text style={g.tagText}>{defaultView === view ? "♡ Default view" : "♡ Set as default"}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => { setExpanded(false); setView("month"); }} style={s.viewTab}><Text style={g.tagText}>Collapse</Text></Pressable>
                  </View>
                  {preferenceError && <Text accessibilityRole="alert" style={g.errorText}>Could not save your default view.</Text>}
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
                <View style={[g.card, s.calendar]}>
                  <DecorativeFrame variant="calendar" />
                  {!expanded && <Pressable accessibilityRole="button" accessibilityLabel="Expand calendar" onPress={() => setExpanded(true)} style={StyleSheet.absoluteFill} />}
                  <View
                    pointerEvents="box-none"
                    style={{
                      padding: theme.spacing.sm,
                      backgroundColor: "transparent",
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <Pressable accessibilityRole="button" accessibilityLabel="Calendar views" onPress={() => setExpanded(!expanded)} style={s.calendarIcon}>
                        <SymbolView name={{ ios: "rectangle.grid.2x2", android: "view_module", web: "view_module" }} size={20} tintColor={theme.colors.rose} />
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel="Cycle settings" onPress={() => openPanel("settings")} style={s.calendarIcon}>
                        <SymbolView name={{ ios: "gearshape", android: "settings", web: "settings" }} size={18} tintColor={theme.colors.rose} />
                      </Pressable>
                    </View>
                    <MonthNavigation
                      compact
                      month={month}
                      onChange={changeMonth}
                      onTitlePress={() => setJumpOpen(true)}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Return to current month"
                      onPress={() => changeMonth(parseDate(today))}
                      style={{ alignSelf: "center", padding: 4 }}
                    >
                      <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                        ↺ Today
                      </Text>
                    </Pressable>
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
                      rowHeight={expanded ? Math.max(rowHeight, theme.calendar.maxRowHeight) : rowHeight}
                      historicalBefore={timeline.anchor}
                      onBlankPress={() => setExpanded(true)}
                      onSelect={(day) => openDay(day)}
                    />
                    <OrnamentalDivider />
                    <CalendarLegend compact />
                  </View>
                </View>
              </CalendarSwipeArea> : (
                <View style={[g.card, g.stack, { borderTopLeftRadius: 0, borderTopRightRadius: 0, borderTopWidth: 0, boxShadow: undefined }]}>
                  <MonthNavigation compact month={month} onChange={changeMonth} onTitlePress={() => setJumpOpen(true)} />
                  <Pressable accessibilityRole="button" onPress={() => changeMonth(parseDate(today))}>
                    <Text style={g.linkText}>↺ Today</Text>
                  </Pressable>
                  <CalendarAgenda mode={view} focus={focus} today={today} data={data} settings={onboarding} onSelect={openDay} onNavigate={changeMonth} />
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Read today’s verse"
                onPress={() => setVerseOpen(true)}
                style={[
                  g.card,
                  { marginTop: theme.spacing.md, gap: theme.spacing.sm },
                ]}
              >
                <DecorativeFrame variant="verse" />
                <Text style={[g.heading, { fontSize: 26 }]}>
                  ✝ Today’s verse <TitleFlourish />
                </Text>
                <Text
                  style={[
                    g.body,
                    {
                      fontFamily: theme.fonts.heading,
                      fontSize: 22,
                      lineHeight: 28,
                    },
                  ]}
                >
                  {dailyVerse(today).text}
                </Text>
                <Text style={s.savedPreview}>
                  {dailyVerse(today).reference} · KJV · Tap to reflect
                </Text>
              </Pressable>
              <View style={{ marginTop: theme.spacing.md }}>
                <IllustrationPlaceholder />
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
      {journalOpen && <JournalBook onClose={() => setJournalOpen(false)} />}
      {verseOpen && (
        <VersePopup day={today} onClose={() => setVerseOpen(false)} />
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
  return StyleSheet.create({
    content: {
      paddingHorizontal: theme.spacing.sm,
      paddingTop: theme.spacing.xs,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: theme.spacing.sm,
      paddingBottom: theme.spacing.xs,
    },
    brand: {
      fontFamily: theme.fonts.heading,
      fontSize: width < 360 ? 22 : width < 400 ? 26 : 33,
      color: c.onBackground,
      minWidth: 0,
      flexShrink: 1,
    },
    viewTab: { flex: 1, minHeight: theme.layout.touchTarget, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
    calendarIcon: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    calendar: {
      backgroundColor: c.calendarSurface,
      paddingHorizontal: theme.decoration === "botanical" ? 28 : theme.spacing.sm,
      paddingVertical: theme.spacing.lg,
      minHeight: theme.decoration === "botanical" ? 212 : undefined,
    },
    savedPreview: { ...g.body, fontSize: 12, marginTop: theme.spacing.xs },
  });
};
