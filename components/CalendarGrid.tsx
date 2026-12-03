import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { createGlobalStyles, type Theme } from '@/constants/Theme';
import { estimateCyclePhases, mixColor, dateKey, addDays, type EstimatedPhase, type CycleKind, type DateRange } from '@/utils/cycle';
import { christianDays } from '@/utils/faith';
import { useAppTheme } from './ThemeProvider';
import { TitleFlourish } from './DecorativeFrame';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function DropMarker({ color, size }: { color: string; size?: number }) {
  return <View pointerEvents="none" accessible={false} testID="menstrual-drop" style={size ? { width: size, height: size } : StyleSheet.absoluteFill}>
    <View style={{ position: 'absolute', width: '70%', height: '70%', left: '15%', top: '17%', backgroundColor: color,
      borderTopLeftRadius: 2, borderTopRightRadius: 100, borderBottomLeftRadius: 100, borderBottomRightRadius: 100,
      transform: [{ rotate: '45deg' }] }} />
  </View>;
}
export function FlowerMarker({ color, size }: { color: string; size?: number }) {
  return <View pointerEvents="none" accessible={false} style={size ? { width: size, height: size } : StyleSheet.absoluteFill}>
    {Array.from({ length: 5 }, (_, index) => {
      const angle = (index * 72 - 90) * Math.PI / 180;
      return <View key={index} style={{ position: 'absolute', width: '52%', height: '52%', borderRadius: 100,
        left: `${24 + 24 * Math.cos(angle)}%`, top: `${24 + 24 * Math.sin(angle)}%`, backgroundColor: color }} />;
    })}
    <View style={{ position: 'absolute', left: '20%', top: '20%', width: '60%', height: '60%', borderRadius: 100, backgroundColor: color }} />
  </View>;
}
export function MonthNavigation({ month, onChange, onTitlePress, compact = false }: {
  month: Date; onChange: (month: Date) => void; onTitlePress?: () => void; compact?: boolean;
}) {
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  const title = <Pressable accessibilityRole="button" accessibilityLabel={`${month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}, open calendar`} onPress={onTitlePress} disabled={!onTitlePress} style={s.monthTitle}><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}><TitleFlourish /><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.month, compact && { fontSize: theme.calendar.compactMonthFontSize }]}>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text><TitleFlourish /></View></Pressable>;
  const previous = <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => onChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))} style={s.arrow}><Text style={s.arrowText}>‹</Text></Pressable>;
  const next = <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => onChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))} style={s.arrow}><Text style={s.arrowText}>›</Text></Pressable>;
  return <View style={s.monthRow}>{previous}{title}{next}</View>;
}
export function CalendarGrid({ month, today, days, selected, range, previewKind, predictedDays = {}, pendingDays = {}, phaseDays, onSelect, maxSelectableDate, rowHeight: requestedRowHeight }: {
  maxSelectableDate?: string; phaseDays?: Record<string, EstimatedPhase>; predictedDays?: Record<string, CycleKind>; pendingDays?: Record<string, true>; month: Date; today: string; days: Record<string, CycleKind>; selected?: string;
  range?: DateRange; previewKind?: CycleKind | null; onSelect: (key: string) => void; rowHeight?: number;
}) {
  const { theme, todayMarker } = useAppTheme();
  const rowHeight = requestedRowHeight ?? theme.calendar.defaultRowHeight;
  const s = useMemo(() => createStyles(theme), [theme]);
  const c = theme.colors;
  const phases = useMemo(() => phaseDays ?? estimateCyclePhases({ version: 1, days, pendingDays, journal: {} }, month, today), [phaseDays, days, pendingDays, month, today]);
  const holidays = useMemo(() => christianDays(month.getFullYear()), [month]);
  const premenstrual = useMemo(() => {
    const dates = new Set<string>();
    for (const [key, kind] of Object.entries(predictedDays)) {
      if (kind !== 'menstrual' || predictedDays[addDays(key, -1)] === 'menstrual') continue;
      for (let offset = 1; offset <= 4; offset++) dates.add(addDays(key, -offset));
    }
    return dates;
  }, [predictedDays]);
  const totalDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const count = Math.ceil((month.getDay() + totalDays) / 7) * 7;
  return <>
    <View style={s.grid}>{weekdays.map(day => <Text key={day} style={[s.weekday, rowHeight < 50 && { paddingBottom: 4, fontSize: 11 }]}>{day}</Text>)}</View>
    <View style={s.grid}>{Array.from({ length: count }, (_, index) => {
      const day = index - month.getDay() + 1;
      if (day < 1 || day > totalDays) return <View key={index} style={[s.cell, { height: rowHeight }]} />;
      const key = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
      const inRange = !!range?.start && key >= range.start && key <= (range.end ?? range.start);
      const kind = inRange ? previewKind : days[key] ?? predictedDays[key];
      const estimated = !inRange && !!kind && (!days[key] || pendingDays[key] || key > today);
      const fill = kind === 'menstrual' ? c.calendarPeriod : c.calendarFertile;
      const displayFill = estimated ? mixColor(fill, c.calendarSurface, theme.opacity.predictionBlend) : fill;
      const phase = !kind && !inRange ? phases[key] : undefined;
      const isToday = key === today;
      const isPremenstrual = premenstrual.has(key) && !kind && !inRange;
      const markerColor = kind === 'menstrual' ? c.todayPeriod : kind === 'ovulation' ? c.todayFertile : c.today;
      const label = [new Date(month.getFullYear(), month.getMonth(), day).toDateString(), isToday && 'Today', isPremenstrual && 'Possible premenstrual days (estimate)', phase && `Estimated ${phase} phase`, kind === 'menstrual' && 'Menstrual', estimated && 'Unconfirmed estimate', kind === 'ovulation' && 'Ovulation', inRange && 'In selected range', holidays[key]?.name].filter(Boolean).join(', ');
      return <View key={key} style={[s.cell, { height: rowHeight }, isToday && { paddingBottom: 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!!maxSelectableDate && key > maxSelectableDate} accessibilityState={{ selected: inRange || key === selected, disabled: !!maxSelectableDate && key > maxSelectableDate }} onPress={() => onSelect(key)} style={[
          s.day,
          !!maxSelectableDate && key > maxSelectableDate && { opacity: 0.3 },
          { maxWidth: Math.min(theme.calendar.dayMaxWidth, rowHeight - (isToday ? 12 : 4)) },

          (key === selected || inRange) && { borderWidth: 1.5, borderColor: kind === 'menstrual' ? c.todayPeriod : kind === 'ovulation' ? c.todayFertile : c.calendarText },
          isToday && { borderWidth: 2, borderColor: markerColor, borderRadius: theme.radius.pill },
        ]}>
          {isPremenstrual && <View testID="predicted-premenstrual" pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { borderRadius: theme.radius.pill, backgroundColor: mixColor(c.calendarLuteal, c.calendarSurface, 0.22) }]} />}
          {phase && !isPremenstrual && <View testID={`estimated-${phase}`} pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { borderRadius: theme.radius.pill, backgroundColor: phase === 'luteal' ? c.calendarLuteal : c.calendarFollicular }]} />}
          {kind === 'menstrual' && <DropMarker color={displayFill} />}
          {kind === 'ovulation' && <FlowerMarker color={displayFill} />}
          {holidays[key] && <Text accessible={false} style={{ position: 'absolute', top: 1, right: 2, color: c.today, fontSize: 10 }}>✝</Text>}
          <Text style={[s.dayText, rowHeight < 50 && { fontSize: theme.calendar.compactDayFontSize }, isToday && { color: markerColor, fontSize: rowHeight < 44 ? 13 : 19 }]}>{day}</Text>

        </Pressable>
        {isToday && <View testID="today-marker" pointerEvents="none" accessible={false} style={{ position: 'absolute', bottom: -1, alignItems: 'center', justifyContent: 'center', height: 8 }}>{todayMarker === 'heart' ? <Text style={{ color: c.todayPeriod, fontSize: 10, lineHeight: 10 }}>♥</Text> : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.calendarText }} />}</View>}
      </View>;
    })}</View>
  </>;
}
export function CalendarLegend({ compact = false }: { compact?: boolean }) {
  const { theme, todayMarker } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  return <><View style={[s.legend, compact && { paddingTop: 4, marginTop: 4, gap: 12 }]}>
    <View style={s.legendItem}><DropMarker color={theme.colors.calendarPeriod} size={15}/><Text style={s.legendText}>Tracked period</Text></View>
    <View style={s.legendItem}><DropMarker color={mixColor(theme.colors.calendarPeriod,theme.colors.calendarSurface,theme.opacity.predictionBlend)} size={15}/><Text style={s.legendText}>Predicted</Text></View>
    <View style={s.legendItem}><FlowerMarker color={mixColor(theme.colors.calendarFertile,theme.colors.calendarSurface,theme.opacity.predictionBlend)} size={15}/><Text style={s.legendText}>Estimated ovulation</Text></View>
    <View style={s.legendItem}><View style={{flexDirection:'row',gap:2}}><View style={{width:8,height:8,borderRadius:4,backgroundColor:theme.colors.calendarFollicular}}/><View style={{width:8,height:8,borderRadius:4,backgroundColor:theme.colors.calendarLuteal}}/></View><Text style={s.legendText}>Estimated cycle phases</Text></View>
    <View style={s.legendItem}>{todayMarker === 'heart' ? <Text style={{ color: theme.colors.todayPeriod, fontSize: 12 }}>♥</Text> : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.calendarText }} />}<Text style={s.legendText}>Today</Text></View>
  </View></>;
}
const createStyles = (theme: Theme) => {
  const g = createGlobalStyles(theme);
  const c = theme.colors;
  return StyleSheet.create({
    monthRow: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.xs },
    monthTitle: { flex: 1, minHeight: theme.layout.touchTarget, justifyContent: 'center' },
    month: { ...g.heading, fontSize: theme.calendar.monthFontSize, textAlign: 'center' },
    arrow: { width: theme.layout.touchTarget, height: theme.layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
    arrowText: { color: c.text, fontSize: 38, lineHeight: 42 },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    weekday: { width: '14.2857%', textAlign: 'center', color: c.text, fontFamily: theme.fonts.body, fontSize: 12, paddingBottom: theme.spacing.sm },
    cell: { width: '14.2857%', height: theme.calendar.defaultRowHeight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
    day: { width: '100%', maxWidth: theme.calendar.dayMaxWidth, aspectRatio: 1, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
    dayText: { color: c.calendarText, fontSize: theme.calendar.dayFontSize, fontFamily: theme.fonts.body },
    legend: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: theme.spacing.sm, borderTopWidth: 1, borderTopColor: c.border, paddingTop: theme.spacing.sm, marginTop: theme.spacing.xs },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 13, height: 13, borderRadius: theme.radius.pill },
    legendText: { ...g.caption, color: c.text },
  });
};
