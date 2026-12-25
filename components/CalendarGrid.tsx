import { fieldWebProps } from "./FieldBox";
import { PregnancyCalendarMarker } from "./PregnancyCalendarMarker";
import { pregnancyMarkerLabel, type PregnancyMarker } from "@/utils/pregnancyCalendar";
import { useMemo, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/Themed";
import { calendarMarkerColors, createGlobalStyles, type Theme } from "@/constants/Theme";
import {
  mixColor,
  otherSymptoms,
  dateKey,
  type CycleObservation,
  type EstimatedPhase,
  type CycleKind,
  type DateRange,
} from "@/utils/cycle";
import { christianDays } from "@/utils/faith";
import { useAppTheme } from "./ThemeProvider";
import { bleedingColor, botanicalPeriodColor, DropMarker, FlowerMarker, OtherBleedingMarker, TodayOutline } from "./CycleMarkers";
import { TitleFlourish } from "./DecorativeFrame";

const todayDotSize = 6 * 1.05;
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function MonthNavigation({
  month,
  onChange,
  onTitlePress,
  datePicker = false,
  headerActions,
  navigation,
}: {
  month: Date;
  onChange: (month: Date) => void;
  onTitlePress?: () => void;
  datePicker?: boolean;
  navigation?: { title: string; subtitle?: string; previous?: () => void; next?: () => void; unit: "cycle" | "month" };
  headerActions?: {
    leading: ReactNode;
    trailing: ReactNode;
    compact: boolean;
    titleSize: number;
    actionInset: number;
    titleInset: number;
  };
}) {
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  const monthLabel = navigation?.title ?? month.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const title = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole={onTitlePress ? "button" : "header"}
      accessibilityLabel={onTitlePress ? `${monthLabel}, open calendar` : monthLabel}
      onPress={onTitlePress}
      disabled={!onTitlePress}
      style={s.monthTitle}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          width: "100%",
        }}
      >
        <TitleFlourish small compact={headerActions?.compact} />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          style={[
            s.month,
            { flexShrink: 1, minWidth: 0 },
            headerActions && { fontSize: headerActions.titleSize, lineHeight: Math.ceil(headerActions.titleSize * 1.17) },
          ]}
        >
          {monthLabel}
        </Text>
        <TitleFlourish small mirrored compact={headerActions?.compact} />
      </View>
      {navigation?.subtitle && <Text style={{ fontSize: 12, textAlign: "center", color: theme.colors.text }}>{navigation.subtitle}</Text>}
    </Pressable>
  );
  const previous = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole="button"
      accessibilityLabel={`Previous ${navigation?.unit ?? "month"}`}
      disabled={!!navigation && !navigation.previous}
      accessibilityState={{ disabled: !!navigation && !navigation.previous }}
      onPress={navigation ? navigation.previous : () => onChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
      hitSlop={headerActions?.compact ? { left: 4, right: 4 } : undefined}
      style={[s.arrow, headerActions?.compact && s.compactArrow, !!navigation && !navigation.previous && { opacity: theme.opacity.disabled }]}
    >
      <Text style={s.arrowText}>‹</Text>
    </Pressable>
  );
  const next = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole="button"
      accessibilityLabel={`Next ${navigation?.unit ?? "month"}`}
      disabled={!!navigation && !navigation.next}
      accessibilityState={{ disabled: !!navigation && !navigation.next }}
      onPress={navigation ? navigation.next : () => onChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
      hitSlop={headerActions?.compact ? { left: 4, right: 4 } : undefined}
      style={[s.arrow, headerActions?.compact && s.compactArrow, !!navigation && !navigation.next && { opacity: theme.opacity.disabled }]}
    >
      <Text style={s.arrowText}>›</Text>
    </Pressable>
  );
  return (
    <>
      {headerActions && (
        <View style={[s.monthActions, { marginHorizontal: headerActions.actionInset }]}>
          {headerActions.leading}
          {headerActions.trailing}
        </View>
      )}
      <View style={[s.monthRow, headerActions && { marginHorizontal: headerActions.titleInset }]}>
        {previous}
        {title}
        {next}
      </View>
    </>
  );
}

export function CalendarGrid({
  month,
  today,
  days,
  selected,
  range,
  previewKind,
  predictedDays = {},
  pendingDays = {},
  phaseDays,
  observations = {},
  lutealProgress = {},
  pregnancyMarkers = {},
  pregnancyWeek,
  onSelect,
  maxSelectableDate,
  rowHeight: requestedRowHeight,
  historicalBefore,
  datePicker = false,
  onBlankPress,
  onLongSelect,
}: {
  historicalBefore?: string;
  datePicker?: boolean;
  onBlankPress?: () => void;
  onLongSelect?: (day: string, x: number, y: number) => void;
  observations?: Record<string, CycleObservation>;
  lutealProgress?: Record<string, number>;
  pregnancyMarkers?: Record<string, PregnancyMarker[]>;
  pregnancyWeek?: (day: string) => number | undefined;
  maxSelectableDate?: string;
  phaseDays?: Record<string, EstimatedPhase>;
  predictedDays?: Record<string, CycleKind>;
  pendingDays?: Record<string, true>;
  month: Date;
  today: string;
  days: Record<string, CycleKind>;
  selected?: string;
  range?: DateRange;
  previewKind?: CycleKind | null;
  onSelect: (key: string) => void;
  rowHeight?: number;
}) {
  const { name, theme } = useAppTheme();
  const rowHeight = requestedRowHeight ?? theme.calendar.defaultRowHeight;
  const s = useMemo(() => createStyles(theme), [theme]);
  const c = theme.colors;
  const phases = phaseDays ?? {};
  const holidays = useMemo(() => christianDays(month.getFullYear()), [month]);
  const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const showGrid = (name === "grace" || name === "sanctuary") && !datePicker;
  const totalDays = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  const count =
    Math.ceil(
      (firstWeekday + totalDays) /
        7,
    ) * 7;
  return (
    <>
      <View style={s.grid}>
        {weekdays.map((day) => (
          <Text
            key={day}
            style={[
              s.weekday,
              rowHeight < 50 && { paddingBottom: 4, fontSize: 11 },
            ]}
          >
            {day}
          </Text>
        ))}
      </View>
      <View style={s.grid}>
        {Array.from({ length: count }, (_, index) => {
          const day = index - firstWeekday + 1;
          if (day < 1 || day > totalDays)
            return onBlankPress ? <Pressable key={index} accessible={false} tabIndex={-1} onPress={onBlankPress} style={[s.cell, { height: rowHeight }]} /> : <View key={index} style={[s.cell, { height: rowHeight }]} />;
          const key = dateKey(
            new Date(month.getFullYear(), month.getMonth(), day),
          );
          const inRange =
            !!range?.start &&
            key >= range.start &&
            key <= (range.end ?? range.start);
          const markers = pregnancyMarkers[key] ?? [];
          const missed = markers.includes("missed") && key <= today && (!days[key] || pendingDays[key]) && !datePicker;
          const kind = inRange && !datePicker
            ? previewKind
            : (days[key] ?? (missed ? "menstrual" : predictedDays[key]));
          const estimated =
            !inRange &&
            !!kind &&
            (!days[key] || pendingDays[key] || key > today);
          const observation = observations[key];
          const amount = observation?.kind === "menstrual" ? ({ spotting: 1, light: 2, normal: 3, heavy: 4 } as const)[observation.flow ?? "normal"] : undefined;
          const fill =
            kind === "menstrual" ? c.calendarPeriod : c.calendarFertile;
          const period = kind === "menstrual";
          const richPeriodShades = period && (name === "grace" || name === "sanctuary");
          const displayFill = period && estimated
            ? c.predictedPeriod
            : period && amount === 1 && c.calendarSpotting
              ? c.calendarSpotting
              : richPeriodShades
                ? botanicalPeriodColor(fill, amount)
                : estimated
                  ? mixColor(fill, c.calendarSurface, theme.opacity.predictionBlend)
                  : period && amount ? bleedingColor(amount, fill) : fill;
          const phase = !kind && (datePicker || !inRange) ? phases[key] : undefined;
          const isToday = key === today;
          const historical = !!historicalBefore && key < historicalBefore;
          const other = otherSymptoms(observation);
          const bleeding =
            observation?.kind === "menstrual"
              ? (observation.bleedingType ??
                (observation.flow === "spotting" ? "spotting" : "period"))
              : "period";
          const markerColor = c.calendarInk;
          const dateColor = estimated ? c.calendarInk
            : kind === "ovulation" ? c.onFertile
            : kind === "menstrual" ? c.onPeriod
            : c.calendarInk;
          const detailMarkers = markers.filter(mark => mark !== "missed" && mark !== "positive");
          const week = pregnancyWeek?.(key);
          const label = [
            new Date(month.getFullYear(), month.getMonth(), day).toDateString(),
            isToday && "Today",
            phase && `Estimated ${phase} phase`,
            kind === "menstrual" &&
              (estimated
                ? "Predicted period"
                : bleeding === "period"
                  ? "Recorded period"
                  : `Recorded ${bleeding} bleeding`),
            estimated && "Unconfirmed estimate",
            kind === "ovulation" &&
              (estimated
                ? "Estimated ovulation"
                : "User-reported suspected ovulation"),
            other.bleeding && "Other bleeding recorded",
            other.discharge && "Discharge recorded",
            inRange && "In selected range",
            holidays[key]?.name,
            ...markers.filter(mark => mark !== "missed" || missed).map(mark => pregnancyMarkerLabel[mark]),
            week !== undefined && `Pregnancy week ${week}`,
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <View
              key={key}
              style={[
                s.cell,
                { height: rowHeight },
                isToday && { paddingBottom: 8 },
              ]}
            >
              {showGrid && index % 7 !== 6 && day < totalDays && <View aria-hidden style={s.columnDivider} />}
              {showGrid && day + 7 <= totalDays && <View aria-hidden style={s.rowDivider} />}
              <Pressable
                {...(datePicker ? fieldWebProps : {})}
                accessibilityRole="button"
                accessibilityLabel={label}
                disabled={!!maxSelectableDate && key > maxSelectableDate}
                accessibilityState={{
                  selected: inRange || key === selected,
                  disabled: !!maxSelectableDate && key > maxSelectableDate,
                }}
                onPress={() => onSelect(key)}
                onLongPress={onLongSelect && (kind || observation) ? e => onLongSelect(key, e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
                style={[
                  s.day,
                  !!maxSelectableDate &&
                    key > maxSelectableDate && { opacity: 0.3 },
                  {
                    maxWidth: Math.min(
                      theme.calendar.dayMaxWidth,
                      rowHeight - (isToday ? 12 : 4),
                    ),
                  },
                ]}
              >
                <DayVisual
                  kind={kind ?? undefined}
                  fertileOutline={!estimated && observation?.kind === "ovulation" && observation.mucus === "stretchy" ? c.fertileMucusOutline : undefined}
                  phase={phase}
                  selected={!datePicker && !isToday && (key === selected || inRange)}
                  estimated={!!estimated}
                  predictedPeriodOutline={c.predictedPeriodOutline}
                  predictedOutlineWidth={theme.calendar.predictedPeriodOutlineWidth}
                  fill={
                    kind
                      ? historical && !richPeriodShades && !(period && estimated) ? mixColor(displayFill, calendarMarkerColors.historical, 0.7) : displayFill
                      : phase === "luteal"
                        ? c.calendarLuteal
                        : phase === "follicular"
                          ? c.calendarFollicular
                          : c.calendarSurface
                  }
                  surface={c.calendarSurface}
                  border={c.calendarInk}
                  selectedDateOutline={c.selectedDateOutline}
                  progress={lutealProgress[key]}
                />
                {isToday && <TodayOutline kind={kind ?? undefined} color={markerColor} />}
                {holidays[key] && (
                  <Text
                    accessible={false}
                    style={{
                      position: "absolute",
                      top: 1,
                      right: 2,
                      color: c.today,
                      fontSize: 10,
                    }}
                  >
                    {holidays[key].icon ?? "✝"}
                  </Text>
                )}
                <Text
                  style={[
                    s.dayText,
                    { color: dateColor },
                    rowHeight < 50 && {
                      fontSize: theme.calendar.compactDayFontSize,
                    },
                    isToday && {
                      fontSize: rowHeight < 44 ? 13 : 19,
                    },
                  ]}
                >
                  {day}{datePicker && (inRange || key === selected) ? " ✓" : ""}
                </Text>
                {missed && <View accessible={false} pointerEvents="none" style={{ position: "absolute",
                  width: rowHeight < 44 ? 23 : 31, height: 2, borderRadius: 1, backgroundColor: c.calendarInk,
                  transform: [{ rotate: "-48deg" }] }} />}
                {(detailMarkers.length || week !== undefined) ? <View accessible={false} pointerEvents="none"
                  style={{ position: "absolute", bottom: 0, flexDirection: "row", alignItems: "center", gap: 1, maxWidth: "100%" }}>
                  {detailMarkers.slice(0, 3).map((mark, index) => <PregnancyCalendarMarker key={index} mark={mark} size={10} color={dateColor} />)}
                  {detailMarkers.length > 3 && <Text style={{ color: dateColor, fontSize: 9 }}>+{detailMarkers.length - 3}</Text>}
                  {!detailMarkers.length && week !== undefined && <Text style={{ color: dateColor, fontSize: 8 }}>W{week}</Text>}
                </View> : null}
                {other.bleeding && <OtherBleedingMarker bleeding={other.bleeding} red={c.todayPeriod} />}
              </Pressable>
              {isToday && (
                <View
                  testID="today-marker"
                  accessible={false}
                  style={{ pointerEvents: "none",
                    position: "absolute",
                    bottom: 2,
                    width: todayDotSize,
                    height: todayDotSize,
                    borderRadius: todayDotSize / 2,
                    backgroundColor: c.calendarInk,
                  }}
                />
              )}
            </View>
          );
        })}
      </View>
    </>
  );
}
export function DayVisual({
  kind,
  phase,
  selected,
  estimated,
  predictedPeriodOutline,
  predictedOutlineWidth,
  selectedDateOutline,
  fill,
  surface,
  border,
  progress = 0.5,
  fertileOutline,
}: {
  kind?: CycleKind;
  phase?: EstimatedPhase;
  selected: boolean;
  estimated: boolean;
  predictedPeriodOutline: string;
  predictedOutlineWidth: number;
  selectedDateOutline?: string;
  fill: string;
  surface: string;
  border: string;
  progress?: number;
  fertileOutline?: string;
}) {
  const periodOutline = estimated && kind === "menstrual" ? predictedPeriodOutline : undefined;
  const shape = (color: string, outline?: string) =>
    kind === "menstrual" ? (
      <DropMarker color={color} outline={outline} outlineWidth={predictedOutlineWidth} />
    ) : kind === "ovulation" ? (
      <FlowerMarker color={color} />
    ) : (
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: color, borderRadius: 100 },
        ]}
      />
    );
  const layer = (size: number, color: string, key: string) => (
    <View
      key={key}
      style={{
        position: "absolute",
        width: `${size}%`,
        height: `${size}%`,
        left: `${(100 - size) / 2}%`,
        top: `${(100 - size) / 2}%`,
      }}
    >
      {key === "fill" && phase === "follicular" && !kind
        ? <View style={[StyleSheet.absoluteFill, { borderRadius: 100, borderWidth: 1.3, borderColor: color }]} />
        : shape(color, key === "fill" ? periodOutline : undefined)}
    </View>
  );
  return (
    <View
      accessible={false}
      style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}
    >
      {selected && (
        <>
          {layer(100, selectedDateOutline ?? border, "selection")}
          {layer(91, surface, "selection-gap")}
        </>
      )}
      {(kind || phase) && layer(estimated ? 73 : 82, fill, "fill")}
      {kind === "ovulation" && fertileOutline && <View style={{ position: "absolute", inset: "23%" }}><FlowerMarker color={fertileOutline} outlined /></View>}
      {phase === "luteal" && !kind && (
        <MoonDisc progress={progress} fill={fill} border={border} />
      )}
    </View>
  );
}
/** Decorative cycle progression, not the astronomical moon or a measured hormone level. */
export function MoonDisc({
  progress,
  fill,
  border,
}: {
  progress: number;
  fill: string;
  border: string;
}) {
  const angle = Math.max(0.04, Math.min(0.96, progress)) * Math.PI * 2,
    waxing = angle <= Math.PI,
    terminator = Math.cos(angle);
  return (
    <View
      accessible={false}
      testID="luteal-moon"
      style={{ pointerEvents: "none",
        position: "absolute",
        width: "82%",
        height: "82%",
        left: "9%",
        top: "9%",
        borderRadius: 100,
        overflow: "hidden",
      }}
    >
      {Array.from({ length: 28 }, (_, i) => {
        const y = ((i + 0.5) / 28) * 2 - 1,
          r = Math.sqrt(1 - y * y),
          left = waxing ? terminator * r : -r,
          right = waxing ? r : -terminator * r;
        return (
          <View
            key={i}
            style={{
              position: "absolute",
              top: `${(i / 28) * 100}%`,
              height: "3.7%",
              left: `${(left + 1) * 50}%`,
              width: `${Math.max(0, right - left) * 50}%`,
              backgroundColor: mixColor(fill, border, 0.17),
            }}
          />
        );
      })}
    </View>
  );
}
export function CalendarLegend() {
  const { theme } = useAppTheme();
  const s = useMemo(() => createStyles(theme), [theme]);
  const c = theme.colors;
  return (
    <View style={s.legend}>
      {([true, false] as const).map((estimated) => {
        const shade = (color: string) => estimated
          ? mixColor(color, c.calendarSurface, theme.opacity.predictionBlend)
          : color;
        return (
          <View key={estimated ? "estimated" : "logged"} style={s.legendItem}
            accessible accessibilityLabel={estimated ? "Estimated period, ovulation and luteal phase" : "Logged period and ovulation. Luteal phases are estimates."}>
            <DropMarker color={estimated ? c.predictedPeriod : c.calendarPeriod} outline={estimated ? c.predictedPeriodOutline : undefined} outlineWidth={theme.calendar.predictedPeriodOutlineWidth} size={13} />
            <FlowerMarker color={shade(c.calendarFertile)} size={13} />
            <View style={{ width: 13, height: 13 }}>
              <MoonDisc progress={0.4} fill={shade(c.calendarLuteal)} border={estimated ? c.calendarSurface : c.calendarInk} />
            </View>
            <Text style={s.legendText}>{estimated ? "Estimated" : "Logged"}</Text>
          </View>
        );
      })}
      <View style={s.legendItem}>
        <View style={{ width: todayDotSize, height: todayDotSize, borderRadius: todayDotSize / 2, backgroundColor: c.calendarInk }} />
        <Text style={s.legendText}>Today</Text>
      </View>
    </View>
  );
}
const createStyles = (theme: Theme) => {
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
