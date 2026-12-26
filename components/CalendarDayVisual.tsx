import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { DropMarker, FlowerMarker } from "./CycleMarkers";
import { mixColor, ovulationMarkerTint, type CycleKind, type EstimatedPhase } from "@/utils/cycle";
import { calendarGridStyles, calendarTodayDotSize as todayDotSize } from "./calendarGridStyles";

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
  const s = useMemo(() => calendarGridStyles(theme), [theme]);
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
            <FlowerMarker color={estimated ? mixColor(c.calendarFertile, c.calendarSurface, ovulationMarkerTint) : c.calendarFertile} size={13} />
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
