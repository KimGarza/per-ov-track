import {
  CalendarGrid,
  CalendarLegend,
  MonthNavigation,
} from '@/components/CalendarGrid';
import { CalendarSwipeArea } from '@/components/CalendarSwipeArea';
import { useCycleData } from '@/components/CycleDataProvider';
import { CycleOnboardingModal } from '@/components/CycleOnboardingModal';
import {
  DailyVerseReference,
  VerseIconButton,
  VersePopup,
} from '@/components/DailyVerse';
import { DayEditor } from '@/components/DayEditor';
import {
  DecorativeFrame,
  OrnamentalDivider,
  TitleFlourish,
} from '@/components/DecorativeFrame';
import { FaithBackdrop, ThemeFloralAccent } from '@/components/FaithBackdrop';
import { FreeAccessNotice } from '@/components/FreeAccessNotice';
import { IllustrationPlaceholder } from '@/components/IllustrationPlaceholder';
import { JournalBook, JournalIconButton } from '@/components/JournalBook';
import { JumpToDateModal } from '@/components/JumpToDateModal';
import { panelTitles, type PrimaryPanel } from '@/components/PrimaryPanels';
import { MenuButton, usePrimaryPanel } from '@/components/SideMenu';
import { Text } from '@/components/Themed';
import { useAppTheme } from '@/components/ThemeProvider';
import { useToday } from '@/components/useToday';
import { createGlobalStyles, type Theme } from '@/constants/Theme';
import {
  cycleDay,
  dateKey,
  daysBetween,
  estimateCyclePhases,
  parseDate,
  type JournalEntry,
} from '@/utils/cycle';
import { predictionData } from '@/utils/cycleSettings';
import { dailyVerse } from '@/utils/faith';
import { predictedCalendar } from '@/utils/onboarding';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

type Editor = { type: 'day'; day: string; field?: keyof JournalEntry } | null;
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
  const { data, ready, error, retry, onboarding, saveOnboarding, syncStatus } =
    useCycleData();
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
  const [selected, setSelected] = useState(today);
  const [journalOpen, setJournalOpen] = useState(false);
  const [verseOpen, setVerseOpen] = useState(false);
  const predictions = useMemo(
    () => ({
      ...predictedCalendar(data, onboarding, today, month),
      ...predictedCalendar(
        data,
        onboarding,
        today,
        new Date(month.getFullYear(), month.getMonth() + 1, 1),
      ),
    }),
    [data, onboarding, today, month],
  );
  const [editor, setEditor] = useState<Editor>(null);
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
  const currentCycleDay = onboarding.predictionStart
    ? (daysBetween(onboarding.predictionStart, today) %
        onboarding.cycleLength) +
      1
    : cycleDay(data, today);
  const openDay = (day: string, field?: keyof JournalEntry) => {
    setSelected(day);
    setEditor({ type: 'day', day, field });
  };
  const changeMonth = (value: Date) => {
    setMonth(value);
    setSelected(dateKey(value));
  };
  return (
    <SafeAreaView style={g.screen} edges={['top']}>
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
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                style={s.brand}
              >
                Crimson Rhythm
              </Text>
              <DailyVerseReference
                day={today}
                onRead={() => setVerseOpen(true)}
              />
            </View>
            <JournalIconButton onPress={() => setJournalOpen(true)} />
            <VerseIconButton onPress={() => setVerseOpen(true)} />
          </View>
          <FreeAccessNotice />
          {!ready ? (
            <View style={g.card}>
              <Text accessibilityLiveRegion="polite" style={g.body}>
                {error ?? 'Loading your calendar…'}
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
              <Text
                style={[
                  g.caption,
                  {
                    textAlign: 'center',
                    paddingVertical: theme.spacing.md,
                    color: theme.colors.onBackground,
                  },
                ]}
              >
                ♡ Select day to track the story of your cycle.
              </Text>
              <CalendarSwipeArea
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
                  <ThemeFloralAccent />
                  <MonthNavigation
                    compact
                    month={month}
                    onChange={changeMonth}
                    onTitlePress={() => setJumpOpen(true)}
                    onUpdate={() => openPanel('settings')}
                    cycleLabel={
                      currentCycleDay
                        ? `${onboarding.predictionStart ? 'Estimated cycle day' : 'Cycle day'} ${currentCycleDay}`
                        : 'Your cycle'
                    }
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Return to current month"
                    onPress={() => changeMonth(parseDate(today))}
                    style={{ alignSelf: 'center', padding: 4 }}
                  >
                    <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                      ↺ Today
                    </Text>
                  </Pressable>
                  <Text style={g.caption}>
                    Predictions are estimates, not confirmed ovulation or
                    reliable contraception.
                  </Text>
                  <CalendarGrid
                    month={month}
                    today={today}
                    days={data.days}
                    predictedDays={predictions}
                    pendingDays={data.pendingDays}
                    phaseDays={estimateCyclePhases(
                      predictionData(data, onboarding),
                      month,
                      today,
                    )}
                    selected={selected}
                    rowHeight={rowHeight}
                    onSelect={(day) => openDay(day)}
                  />
                  {syncStatus !== 'saved' && (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={{
                        textAlign: 'center',
                        color: theme.colors.muted,
                        fontSize: 11,
                      }}
                    >
                      {syncStatus === 'syncing'
                        ? 'Syncing your changes…'
                        : 'Saved on this device · Waiting to sync'}
                    </Text>
                  )}
                  {syncStatus !== 'saved' && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => openPanel('privacy')}
                    >
                      <Text style={[g.caption, { textAlign: 'center' }]}>
                        View sync status or resolve changes
                      </Text>
                    </Pressable>
                  )}
                  <OrnamentalDivider />
                  <CalendarLegend compact />
                </View>
              </CalendarSwipeArea>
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
        key={jumpOpen ? dateKey(month) : 'closed'}
        visible={jumpOpen}
        initial={month}
        onClose={() => setJumpOpen(false)}
        onJump={changeMonth}
      />
      <CycleOnboardingModal
        visible={ready && !onboarding.completed}
        onSave={saveOnboarding}
      />
      {journalOpen && <JournalBook onClose={() => setJournalOpen(false)} />}
      {verseOpen && (
        <VersePopup day={today} onClose={() => setVerseOpen(false)} />
      )}

      {editor?.type === 'day' && (
        <DayEditor
          key={editor.day}
          day={editor.day}
          predictedKind={predictions[editor.day]}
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
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: theme.spacing.sm,
      paddingBottom: theme.spacing.xs,
    },
    brand: {
      fontFamily: theme.fonts.heading,
      fontSize: width < 360 ? 18 : width < 400 ? 22 : 26,
      color: c.onBackground,
      minWidth: 0,
    },
    calendar: {
      backgroundColor: c.calendarSurface,
      paddingHorizontal: theme.spacing.sm,
      paddingVertical: theme.spacing.xs,
    },
    savedPreview: { ...g.body, fontSize: 12, marginTop: theme.spacing.xs },
  });
};
