import { useSync } from '@/src/providers/SyncProvider';
import { SymbolView } from 'expo-symbols';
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
import { FaithBackdrop } from '@/components/FaithBackdrop';
import { FreeAccessNotice } from '@/components/FreeAccessNotice';
import { JournalBook, JournalIconButton } from '@/components/JournalBook';
import { JumpToDateModal } from '@/components/JumpToDateModal';
import { panelTitles, type PrimaryPanel } from '@/components/PrimaryPanels';
import { MenuButton, usePrimaryPanel } from '@/components/SideMenu';
import { Text } from '@/components/Themed';
import { useAppTheme } from '@/components/ThemeProvider';
import { useToday } from '@/components/useToday';
import { createGlobalStyles, type Theme } from '@/constants/Theme';
import {
  dateKey,
  parseDate,
  type JournalEntry,
} from '@/utils/cycle';
import { dailyVerse } from '@/utils/faith';
import { cycleTimeline } from '@/utils/cycleModel';
import { IllustrationPlaceholder } from '@/components/IllustrationPlaceholder';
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
  const { data, ready, error, retry, onboarding, patchCycleSettings, syncStatus, cloudChecked } =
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
  const [selected, setSelected] = useState<string>();
  const { store: accountStore } = useSync();
  const introSkipped = !!accountStore?.drafts?.['cycle-intro-skipped'];
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileOffered, setProfileOffered] = useState(false);
  const offerProfile = ready && cloudChecked && !onboarding.completed && !onboarding.questionnaireStatus && !profileOffered && !introSkipped;
  const [journalOpen, setJournalOpen] = useState(false);
  const [verseOpen, setVerseOpen] = useState(false);
  const timeline = useMemo(() => cycleTimeline(data, onboarding, today, month), [data, onboarding, today, month]);
  const predictions = timeline.predicted;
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
  const openDay = (day: string, field?: keyof JournalEntry) => {
    setSelected(day);
    setEditor({ type: 'day', day, field });
  };
  const changeMonth = (value: Date) => {
    setMonth(new Date(value.getFullYear(), value.getMonth(), 1));
    setSelected(undefined);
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
          {ready && !onboarding.completed && !onboarding.noticeDismissed && <View style={[g.card, g.row, { marginBottom: theme.spacing.sm }]}><Pressable accessibilityRole="button" onPress={() => setProfileOpen(true)} style={{ flex: 1 }}><Text style={g.body}>Help us get to know your cycle better</Text><Text style={g.linkText}>Continue your optional cycle profile</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Dismiss cycle profile notice" style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }} onPress={() => { void patchCycleSettings({ noticeDismissed: true, questionnaireStatus: onboarding.questionnaireStatus ?? 'skipped' }).catch(() => {}); }}><Text style={g.body}>×</Text></Pressable></View>}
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
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                    <Text style={[g.caption, { flex: 1 }]}>♡ Select day to track the story of your cycle</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Cycle data settings" onPress={() => openPanel('settings')} style={[g.outlineButton, { flexDirection: 'row', gap: 6, paddingHorizontal: 12 }]}>
                      <SymbolView name={{ios:'gearshape',android:'settings',web:'settings'}} size={17} tintColor={theme.colors.rose} /><Text numberOfLines={1} style={g.label}>Cycle Data</Text>
                    </Pressable>
                  </View>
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
                <View style={[g.card, s.calendar]}><View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: theme.colors.botanicalBorder, borderRadius: theme.radius.sm, padding: theme.spacing.sm, backgroundColor: theme.colors.calendarSurface }}>

                  <MonthNavigation compact month={month} onChange={changeMonth} onTitlePress={() => setJumpOpen(true)} />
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
                      {syncStatus === 'syncing' ? 'Syncing your changes…' : syncStatus === 'conflict' ? 'Some changes need your review' : syncStatus === 'action required' ? error ?? 'Your changes need attention' : 'Saved on this device · Waiting to sync'}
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
                </View></View>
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
              <View style={{ marginTop: theme.spacing.md }}><IllustrationPlaceholder /></View>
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
        visible={(profileOpen || offerProfile) && ready}
        onClose={() => { setProfileOpen(false); setProfileOffered(true); }}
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
          predictionWindow={timeline.windows[editor.day]}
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
      paddingHorizontal: width < 400 ? theme.spacing.sm : theme.spacing.md,
      paddingVertical: theme.spacing.lg,
    },
    savedPreview: { ...g.body, fontSize: 12, marginTop: theme.spacing.xs },
  });
};
