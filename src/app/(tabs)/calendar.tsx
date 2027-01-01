import { useCalendarViewPreference } from "@/hooks/useCalendarViewPreference";
import { CalendarScreenHeader, CalendarVerseCard, CalendarViewOptions } from "@/components/CalendarScreenSections";
import { createCalendarScreenStyles } from "@/components/calendarScreenStyles";
import { pregnancyTrackerVisible } from "@/utils/cycleAnchors";
import { pregnancyCalendar, pregnancyWeek } from "@/utils/pregnancyCalendar";
import { PregnancyIcon, PregnancyMenu } from "@/components/PregnancyMenu";
import { CalendarDayActions, type CalendarActionTarget } from "@/components/CalendarDayActions";
import { CalendarAgenda } from "@/components/CalendarAgenda";
import { useAuth } from "@/src/providers/AuthProvider";
import { SymbolView } from "expo-symbols";
import { NavigationIcon } from "@/components/HeaderIcons";
import {
  CalendarGrid,
  CalendarLegend,
  MonthNavigation,
} from "@/components/CalendarGrid";
import { CalendarSwipeArea } from "@/components/CalendarSwipeArea";
import { CalendarSyncNotice } from "@/components/CalendarSyncNotice";
import { useCycleData } from "@/components/CycleDataProvider";
import {
  VersePopup,
} from "@/components/DailyVerse";
import { DayEditor } from "@/components/DayEditor";
import { DailyReflection } from "@/components/DailyReflection";
import { EditSheet } from "@/components/EditSheet";
import {
  CardContour,
  CalendarArtwork,
  OrnamentalDivider,
} from "@/components/DecorativeFrame";
import { FaithBackdrop, VelvetSurface } from "@/components/FaithBackdrop";
import { GothicMoonlight } from "@/components/GothicMoonlight";
import { jumpDateBounds } from "@/utils/dateWheel";
import { recordedDates } from "@/utils/cycleSettings";
import { JumpToDateModal } from "@/components/JumpToDateModal";
import { panelTitles, type PrimaryPanel } from "@/components/PrimaryPanels";
import { usePrimaryPanel } from "@/components/SideMenu";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";
import { useToday } from "@/components/useToday";
import { dateKey, parseDate, type JournalEntry } from "@/utils/cycle";
import { cycleTimeline, cycleSchedule, cycleViewRange, monthHasCycleData } from "@/utils/cycleModel";
import { ChapelArtworkCard } from "@/components/ChapelArtworkCard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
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

type Editor = { type: "day"; day: string; field?: keyof JournalEntry } | null;
export default function HomeScreen() {
  const { name, theme, styles: g } = useAppTheme();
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
    () => createCalendarScreenStyles(theme, viewport.width),
    [theme, viewport.width],
  );
  const [calendarOffset, setCalendarOffset] = useState<{ x: number; y: number } | null>(null);
  const moonlightInset = Math.max(0, (viewport.width - theme.layout.maxWidth) / 2);
  const moonlightHeight = Math.max(viewport.height, viewport.width * 0.8);
  const onCalendarLayout = ({ nativeEvent: { layout: { x, y } } }: LayoutChangeEvent) => {
    setCalendarOffset(current => current?.x === x && current.y === y ? current : { x, y });
  };
  const calendarMoonlight = name === "sanctuary" && calendarOffset && (
    <View accessible={false} style={[{ pointerEvents: "none" }, StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: theme.radius.card }]}>
      <GothicMoonlight width={viewport.width} height={moonlightHeight} x={moonlightInset + calendarOffset.x} y={calendarOffset.y} />
    </View>
  );
  const today = useToday();
  const [month, setMonth] = useState(() => {
    const date = parseDate(today);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const { profile } = useAuth();
  const { preferenceKey, view, defaultView, dispatchView, expanded, setExpanded, preferenceError, saveDefaultView } = useCalendarViewPreference(profile?.sub);
  const [cycleFocus, setCycleFocus] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [dayActions, setDayActions] = useState<CalendarActionTarget>();
  const [pregnancyOpen, setPregnancyOpen] = useState(false);
  const [pregnancyFocus, setPregnancyFocus] = useState<string>();
  const longSelect = (day: string, x: number, y: number) => setDayActions({ day, x, y });
  const [reflectionDay, setReflectionDay] = useState<string>();
  const [verseOpen, setVerseOpen] = useState<"verse" | "prayer">();
  const pregnancyDatesByDay = useMemo(() => pregnancyCalendar(onboarding, today), [onboarding, today]);
  const showPregnancy = pregnancyTrackerVisible(onboarding, data);
  const schedule = useMemo(() => cycleSchedule(data, onboarding, today), [data, onboarding, today]);
  const dateBounds = useMemo(() => jumpDateBounds(today, [...recordedDates(data, onboarding),
    ...Object.keys(data.diary ?? {})]), [data, onboarding, today]);
  const historyStart = dateBounds.minDate.slice(0, 7) + "-01";
  const lastMonth = dateBounds.maxDate.slice(0, 7) + "-01";
  const currentCycle = schedule.ranges.find(range => range.start <= today && range.through >= today);
  const previousAvailableCycle = schedule.ranges.filter(range => range.through < today).at(-1);
  const nextAvailableCycle = schedule.ranges.find(range => range.start > today);
  const cycle = cycleFocus ? schedule.ranges.find(range => range.anchor === cycleFocus) ?? currentCycle : currentCycle;
  const timeline = useMemo(
    () => cycleTimeline(data, onboarding, today, month, schedule),
    [data, onboarding, today, month, schedule],
  );
  const [editor, setEditor] = useState<Editor>(null);
  const editorTimeline = editor && !editor.day.startsWith(dateKey(month).slice(0, 7))
    ? cycleTimeline(data, onboarding, today, parseDate(editor.day), schedule)
    : timeline;
  const [jumpOpen, setJumpOpen] = useState(false);
  const calendarHeight = Math.min(
    viewport.height * 0.75,
    viewport.height - theme.calendar.headerHeight - theme.spacing.lg,
  );
  const rowHeight = Math.max(
    theme.calendar.minRowHeight,
    Math.min(
      viewport.width < 400 ? 54 : viewport.width < 545 ? 62 : theme.calendar.maxRowHeight,
      Math.floor((calendarHeight - theme.calendar.chromeHeight) / 6),
    ),
  );
  const openDay = (day: string, field?: keyof JournalEntry) => {
    setSelected(day);
    setEditor({ type: "day", day, field });
  };
  const changeMonth = (value: Date) => {
    const next = dateKey(new Date(value.getFullYear(), value.getMonth(), 1));
    if (next < historyStart || next > lastMonth) return;
    setMonth(parseDate(next));
    setSelected(undefined);
  };
  const todayDate = parseDate(today);
  const moveCycle = (start: string) => {
    const next = cycleViewRange(data, onboarding, today, parseDate(start), schedule);
    if (next) { setCycleFocus(next.anchor); setSelected(undefined); }
  };
  const previousMonth = dateKey(new Date(month.getFullYear(), month.getMonth() - 1, 1)) >= historyStart;
  const cycleIndex = cycle ? schedule.ranges.indexOf(cycle) : -1;
  const currentCycleIndex = currentCycle ? schedule.ranges.indexOf(currentCycle) : -1;
  const cycleTitle = !cycle || cycle.estimatedStart ? "Cycle" : cycleIndex === currentCycleIndex ? "Current Cycle"
    : cycle.start > today ? "Estimated Cycle"
    : (cycleIndex === currentCycleIndex - 1 || !currentCycle && cycle === previousAvailableCycle) ? "Last Cycle" : "Previous Cycle";
  const cycleSubtitle = cycle && !cycle.estimatedStart
    ? [cycle.start, cycle.through].map(day => parseDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })).join(" – ")
      + (cycle.expected ? " · estimated" : "")
    : undefined;
  const cardWidth = Math.min(viewport.width, theme.layout.maxWidth) - theme.spacing.sm * 2;
  const compactHeader = cardWidth < 400;
  const calendarHeaderInset = theme.spacing.lg;
  const titleInset = compactHeader ? Math.ceil(calendarHeaderInset * 0.7) : calendarHeaderInset;
  const monthTitleSize = compactHeader ? theme.calendar.homeMonthMediumFontSize : theme.calendar.homeMonthFontSize;
  const bibleWidth = Math.min(188, Math.round(cardWidth * 0.29));
  const returnToToday = (
    <Pressable accessibilityRole="button" accessibilityLabel={view === "cycle" ? "Return to current cycle" : "Return to current month"} onPress={() => view === "cycle" ? setCycleFocus(undefined) : changeMonth(todayDate)} style={s.calendarIcon}>
      <SymbolView name={{ ios: "arrow.uturn.backward", android: "today", web: "today" }} size={24} tintColor={theme.colors.rose} />
    </Pressable>
  );
  const showPredictionNotice = (pageMonth: Date) => schedule.enabled && !!schedule.first &&
    (schedule.stale || ((pageMonth.getFullYear() - todayDate.getFullYear()) * 12 + pageMonth.getMonth() - todayDate.getMonth()) >= 3 ||
      view === "cycle" && !!cycle && cycle.start > today);
  const renderCalendarHeader = (pageMonth = month) => (
    <>
      <MonthNavigation
        month={pageMonth}
        onChange={changeMonth}
        navigation={view === "cycle" ? {
          unit: "cycle", title: cycleTitle, subtitle: cycleSubtitle,
          previous: cycle?.previous ? () => moveCycle(cycle.previous!) : !cycle && previousAvailableCycle ? () => moveCycle(previousAvailableCycle.start) : undefined,
          next: cycle?.next ? () => moveCycle(cycle.next!) : !cycle && nextAvailableCycle ? () => moveCycle(nextAvailableCycle.start) : undefined,
        } : {
          unit: "month", title: pageMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
          previous: dateKey(new Date(pageMonth.getFullYear(), pageMonth.getMonth() - 1, 1)) >= historyStart ? () => changeMonth(new Date(pageMonth.getFullYear(), pageMonth.getMonth() - 1, 1)) : undefined,
          next: dateKey(pageMonth).slice(0, 7) + "-01" < lastMonth ? () => changeMonth(new Date(pageMonth.getFullYear(), pageMonth.getMonth() + 1, 1)) : undefined,
        }}
        headerActions={{
          compact: compactHeader,
          titleSize: monthTitleSize,
          actionInset: calendarHeaderInset,
          titleInset,
          notice: schedule.mode === "pending" || schedule.mode === "pregnancy" || schedule.mode === "postpartum"
            ? <Text style={[g.caption, s.headerNotice]}>Pregnancy tracking · Cycle predictions paused</Text>
            : view === "month" && !monthHasCycleData(data, schedule, pageMonth)
              ? <Text numberOfLines={2} style={[g.caption, s.headerNotice]}>No logged cycles</Text> : undefined,
          leading: (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Jump to date" onPress={() => setJumpOpen(true)} style={s.calendarIcon}>
                <SymbolView name={{ ios: "calendar", android: "calendar_today", web: "calendar_today" }} size={24} tintColor={theme.colors.rose} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Change layout" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={s.calendarIcon}>
                <NavigationIcon name="layout" color={theme.colors.rose} />
              </Pressable>
              {returnToToday}
            </View>
          ),
          trailing: (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", flexShrink: 0, gap: 3 }}>
              {showPregnancy && <Pressable accessibilityRole="button" accessibilityLabel="Pregnancy tracking" onPress={() => { setPregnancyFocus(undefined); setPregnancyOpen(true); }} hitSlop={6}>
                <PregnancyIcon color={theme.colors.rose} size={24} />
              </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel="Cycle data settings" onPress={() => openPanel("settings")} hitSlop={{ top: 6, bottom: 6 }} style={s.calendarIcon}>
              <SymbolView name={{ ios: "gearshape", android: "settings", web: "settings" }} size={24} tintColor={theme.colors.rose} />
            </Pressable>
            </View>
          ),
        }}
      />
      {view === "month" && schedule.enabled && !!schedule.first ? (
        <Text accessible={showPredictionNotice(pageMonth)} aria-hidden={!showPredictionNotice(pageMonth)}
          style={[g.caption, s.predictionNotice, !showPredictionNotice(pageMonth) && { opacity: 0 }]}>
          Predictions may be less accurate without recent logs or farther ahead.
        </Text>
      ) : showPredictionNotice(pageMonth) && (
        <Text style={[g.caption, s.predictionNotice]}>Predictions may be less accurate without recent logs or farther ahead.</Text>
      )}
    </>
  );
  const previousPage = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const nextPage = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const renderMonthGrid = (date: Date, active = false) => {
    const pageTimeline = active ? timeline : cycleTimeline(data, onboarding, today, date, schedule);
    return <CalendarGrid
      month={date} today={today} days={data.days} predictedDays={pageTimeline.predicted}
      pendingDays={data.pendingDays} phaseDays={pageTimeline.phases} lutealProgress={pageTimeline.lutealProgress}
      pregnancyMarkers={pregnancyDatesByDay} pregnancyWeek={day => pregnancyWeek(onboarding, day)}
      observations={data.observations} selected={active ? selected : undefined} rowHeight={rowHeight} fixedMonthHeight
      historicalBefore={pageTimeline.anchor} onSelect={openDay} onLongSelect={active ? longSelect : undefined}
      onBlankPress={active ? () => setJumpOpen(true) : undefined}
    />;
  };
  const renderMonthCard = (date: Date, active = false) => (
    <View style={[g.card, g.framedCard, s.calendar, { marginHorizontal: 0 }]}>
      <VelvetSurface rounded />
      {/* Calendar outer frame remains intentionally disabled. */}
      <CalendarArtwork />
      {calendarMoonlight}
      <View style={[s.calendarContent, { pointerEvents: "box-none" }]}>
        {renderCalendarHeader(date)}
        <View style={s.gridContent}>{renderMonthGrid(date, active)}</View>
        <OrnamentalDivider />
        <CalendarLegend />
      </View>
    </View>
  );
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
          <CalendarScreenHeader s={s} cardWidth={cardWidth} today={today}
            onVerse={() => setVerseOpen("verse")} onPrayer={() => setVerseOpen("prayer")}
            onJournal={() => router.push({ pathname: "/(tabs)/journal", params: { day: today } })} />
          {expanded && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss change layout"
            onPress={() => setExpanded(false)} style={[StyleSheet.absoluteFill, { zIndex: 1 }]} />}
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
              <CalendarSyncNotice keys={blockedChanges} dates={blockedReviews} onReview={(date, editor) => {
                if (editor === "journal") router.push({ pathname: "/(tabs)/journal", params: { day: date, review: "1" } });
                else if (editor === "reflection") setReflectionDay(date);
                else openDay(date);
              }} onReviewSettings={() => openPanel("settings")} />
              {expanded && <CalendarViewOptions s={s} view={view} defaultView={defaultView}
                canSaveDefault={!!preferenceKey} preferenceError={preferenceError}
                onClose={() => setExpanded(false)} onDefault={option => void saveDefaultView(option)}
                onSelect={option => {
                  if (option === "cycle" && view !== "cycle") { setCycleFocus(undefined); setSelected(undefined); }
                  dispatchView({ type: "select", value: option });
                }} />}
              {view === "month" ? (
                <View style={{ marginHorizontal: s.calendar.marginHorizontal }} onLayout={name === "sanctuary" ? onCalendarLayout : undefined}>
                  <CalendarSwipeArea page={dateKey(month)}
                    previous={previousMonth && renderMonthCard(previousPage)}
                    next={dateKey(nextPage) <= lastMonth && renderMonthCard(nextPage)}
                    onPrevious={() => changeMonth(previousPage)} onNext={() => changeMonth(nextPage)}>
                    {renderMonthCard(month, true)}
                  </CalendarSwipeArea>
                </View>
              ) : (
                <View style={[g.card, g.framedCard, s.agenda]} onLayout={name === "sanctuary" ? onCalendarLayout : undefined}>
                  <VelvetSurface rounded />
                  <CardContour strengthened />
                  {calendarMoonlight}
                  {renderCalendarHeader()}
                  <CalendarAgenda mode={view} focus={view === "cycle" ? parseDate(cycle?.start ?? today) : month} today={today} data={data} settings={onboarding} schedule={schedule} pregnancyMarkers={pregnancyDatesByDay} onSelect={openDay} onLongSelect={longSelect} />
                </View>
              )}
              <CalendarVerseCard textured s={s} today={today} bibleWidth={bibleWidth} onOpen={() => setVerseOpen("verse")} />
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
        {...dateBounds}
        onClose={() => setJumpOpen(false)}
        onJump={value => {
          if (view === "cycle") dispatchView({ type: "select", value: "month" });
          changeMonth(value);
        }}
      />
      {verseOpen && (
        <VersePopup day={today} prayer={verseOpen === "prayer"} onClose={() => setVerseOpen(undefined)} />
      )}

      {reflectionDay && (
        <EditSheet title={`Reflection · ${reflectionDay}`} onClose={() => setReflectionDay(undefined)}>
          <DailyReflection day={reflectionDay} />
        </EditSheet>
      )}
      {pregnancyOpen && <PregnancyMenu day={pregnancyFocus ?? today} onClose={() => setPregnancyOpen(false)} />}
      {dayActions && <CalendarDayActions target={dayActions} onClose={() => setDayActions(undefined)} onEdit={() => { openDay(dayActions.day); setDayActions(undefined); }} />}
      {editor?.type === "day" && (
        <DayEditor
          key={editor.day}
          day={editor.day}
          predictedKind={editorTimeline.predicted[editor.day]}
          predictionWindow={editorTimeline.windows[editor.day]}
          initialField={editor.field}
          onClose={() => setEditor(null)}
          onOpenPregnancyTracker={() => { setPregnancyFocus(editor.day); setEditor(null); setPregnancyOpen(true); }}
        />
      )}
    </SafeAreaView>
  );
}

