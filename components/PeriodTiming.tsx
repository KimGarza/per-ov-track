import { useState } from "react";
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
  const [pickingStart, setPickingStart] = useState(false);
  const period = observation?.bleedingType === "period" && observation.flow !== "spotting";
  const recordedStart = observation?.periodStart;
  return <View style={g.stack}>
    {period && <>
      <Text style={g.label}>Period timing (optional)</Text>
      <View style={g.tagRow}>
        {([["start", "First day?"], ["end", "Last day?"]] as const).map(([value, label]) =>
          <Pressable key={value} disabled={disabled} accessibilityRole="button"
            accessibilityState={{ selected: observation.periodPosition === value }}
            onPress={() => { setPickingStart(false); onToggleBoundary(value); }}
            style={[g.tag, observation.periodPosition === value && g.tagSelected]}>
            <Text style={g.tagText}>{label}</Text>
          </Pressable>)}
      </View>
      {needsStartChoice && nearbyStart && <View style={g.formSection}>
        <Text style={g.body}>You marked {displayDay(nearbyStart)} as the first day. Move the start to {displayDay(day)}?</Text>
        <ActionButton disabled={disabled} onPress={() => onChooseStart("keep")}>Keep {displayDay(nearbyStart)}</ActionButton>
        <ActionButton disabled={disabled} onPress={() => onChooseStart("move")}>Move start to {displayDay(day)}</ActionButton>
        <ActionButton variant="quiet" disabled={disabled} onPress={() => onChooseStart("separate")}>Log a separate start</ActionButton>
      </View>}
      {observation.periodPosition === "end" && <View style={g.formSection}>
        <Text style={g.label}>This period started (optional)</Text>
        <Text style={g.body}>{recordedStart ? displayDay(recordedStart) : "Start date unknown"}</Text>
        <View style={g.row}>
          <ActionButton disabled={disabled} onPress={() => setPickingStart(!pickingStart)}>
            {pickingStart ? "Close date picker" : recordedStart ? "Change start date" : "Choose start date"}
          </ActionButton>
          {recordedStart && <ActionButton variant="quiet" disabled={disabled}
            onPress={() => { onChooseEndStart(); setPickingStart(false); }}>Clear date</ActionButton>}
        </View>
        {pickingStart && !disabled && <DateSelection single latest={day}
          value={{ start: recordedStart ?? null, end: recordedStart ?? null }}
          onChange={({ start }) => { if (start) onChooseEndStart(start); setPickingStart(false); }} />}
      </View>}
    </>}
    <Text style={g.caption}>Missing days stay unknown. Spotting does not automatically start a new cycle.</Text>
  </View>;
}
