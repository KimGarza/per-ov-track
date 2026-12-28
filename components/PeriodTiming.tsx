import { Pressable, View } from "react-native";
import { parseDate, type CycleObservation } from "@/utils/cycle";
import { ActionButton } from "./ActionButton";
import { DateSelection } from "./DateSelection";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

const displayDay = (day: string) => parseDate(day).toLocaleDateString(undefined, { month: "long", day: "numeric" });

export function PeriodTiming({ day, observation, disabled, nearbyStart, needsStartChoice, onToggleBoundary,
  onChooseStart, onChooseEndStart }: {
  day: string;
  observation?: Extract<CycleObservation, { kind: "menstrual" }>;
  disabled: boolean;
  nearbyStart?: string;
  needsStartChoice: boolean;
  onToggleBoundary: (value: "start" | "end") => void;
  onChooseStart: (value: "keep" | "move" | "separate") => void;
  onChooseEndStart: (value?: string) => void;
}) {
  const { styles: g } = useAppTheme();
  const period = !!observation;
  const recordedStart = observation?.periodStart;
  const selectedBoundary = observation?.periodPosition === "start" ? "start"
    : observation?.periodPosition === "end" || observation?.periodEnd ? "end" : undefined;
  return <View style={g.stack}>
    {period && <>
      <Text style={g.label}>Period timing (optional)</Text>
      <View style={g.tagRow}>
        {([["start", "First day?"], ["end", "Last day?"]] as const).map(([value, label]) =>
          <Pressable key={value} disabled={disabled} accessibilityRole="button"
            accessibilityState={{ selected: (selectedBoundary === value) }}
            onPress={() => onToggleBoundary(value)}
            style={[g.tag, (selectedBoundary === value) && [g.tagSelected, { borderColor: "transparent" }]]}>
            <Text style={g.tagText}>{label}</Text>
          </Pressable>)}
      </View>
      {needsStartChoice && nearbyStart && <View style={g.formSection}>
        <Text style={g.body}>The nearby cycle starts on {displayDay(nearbyStart)}. Move the start to {displayDay(day)}?</Text>
        <ActionButton disabled={disabled} onPress={() => onChooseStart("keep")}>Keep {displayDay(nearbyStart)}</ActionButton>
        <ActionButton disabled={disabled} onPress={() => onChooseStart("move")}>Move start to {displayDay(day)}</ActionButton>
        <ActionButton variant="quiet" disabled={disabled} onPress={() => onChooseStart("separate")}>Log a separate start</ActionButton>
      </View>}
      {observation.periodPosition !== "start" && (observation.periodPosition === "end" || observation.periodEnd) && <View style={g.formSection}>
        <Text style={g.label}>This period started (optional)</Text>
        {disabled ? <Text style={g.body}>{recordedStart ? displayDay(recordedStart) : "Start date unknown"}</Text> : <>
          <DateSelection single latest={day} value={{ start: recordedStart ?? null, end: recordedStart ?? null }}
            onChange={({ start }) => { if (start) onChooseEndStart(start); }} />
          {!!recordedStart && <ActionButton variant="quiet" onPress={() => onChooseEndStart()}>Clear date</ActionButton>}
        </>}
      </View>}
    </>}

  </View>;
}
