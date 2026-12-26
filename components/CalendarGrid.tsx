import { DayVisual } from "./CalendarDayVisual";
import { calendarGridStyles, calendarTodayDotSize as todayDotSize } from "./calendarGridStyles";
import { fieldWebProps } from "./FieldBox";
import { PregnancyCalendarMarker } from "./PregnancyCalendarMarker";
import { pregnancyMarkerLabel, type PregnancyMarker } from "@/utils/pregnancyCalendar";
import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/Themed";
import { calendarMarkerColors } from "@/constants/Theme";
import {
  mixColor,
  ovulationMarkerTint,
  otherSymptoms,
  dateKey,
  type CycleObservation,
  type EstimatedPhase,
  type CycleKind,
  type DateRange,
} from "@/utils/cycle";
import { christianDays } from "@/utils/faith";
import { useAppTheme } from "./ThemeProvider";
import { bleedingColor, botanicalPeriodColor, OtherBleedingMarker, TodayOutline } from "./CycleMarkers";

export { CalendarLegend, MoonDisc } from "./CalendarDayVisual";
export { MonthNavigation } from "./CalendarMonthNavigation";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
  const s = useMemo(() => calendarGridStyles(theme), [theme]);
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
                  ? mixColor(fill, c.calendarSurface, ovulationMarkerTint)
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
                      ? historical && !estimated && kind === "ovulation"
                        ? mixColor(displayFill, calendarMarkerColors.historical, ovulationMarkerTint)
                        : historical && period && !richPeriodShades && !estimated
                          ? mixColor(displayFill, calendarMarkerColors.historical, 0.7)
                          : displayFill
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
