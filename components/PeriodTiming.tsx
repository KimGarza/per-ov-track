import { useState } from "react";
import { Pressable, View } from "react-native";
import { parseDate, type CycleObservation } from "@/utils/cycle";
import { FieldButton } from "./FieldBox";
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
  const { styles: g, theme } = useAppTheme();
  const [pickingStart, setPickingStart] = useState(false);
  const period = !!observation;
  const recordedStart = observation?.periodStart;
  return <View style={g.stack}>
    {period && <>
      <Text style={g.label}>Period timing (optional)</Text>
      <View style={g.tagRow}>
        {([["start", "First day?"], ["end", "Last day?"]] as const).map(([value, label]) =>
          <Pressable key={value} disabled={disabled} accessibilityRole="button"
            accessibilityState={{ selected: (observation.periodPosition === value || value === "end" && !!observation.periodEnd) }}
            onPress={() => { setPickingStart(false); onToggleBoundary(value); }}
            style={[g.tag, (observation.periodPosition === value || value === "end" && !!observation.periodEnd) && g.tagSelected]}>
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
        <Text style={g.body}>{recordedStart ? displayDay(recordedStart) : "Start date unknown"}</Text>
        <View style={g.row}>
          <FieldButton accessibilityRole="button" accessibilityState={{ expanded: pickingStart, disabled }}
            disabled={disabled} onPress={() => setPickingStart(!pickingStart)}
            style={[g.fieldAction, { minWidth: 110, paddingHorizontal: 18, paddingVertical: 11, backgroundColor: theme.colors.surface }, disabled && g.disabled]}>
            <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: "600" }}>
              {pickingStart ? "Close date picker" : recordedStart ? "Change start date" : "Choose start date"}
            </Text>
          </FieldButton>
          {recordedStart && <ActionButton variant="quiet" disabled={disabled}
            onPress={() => { onChooseEndStart(); setPickingStart(false); }}>Clear date</ActionButton>}
        </View>
        {pickingStart && !disabled && <DateSelection single latest={day}
          value={{ start: recordedStart ?? null, end: recordedStart ?? null }}
          onChange={({ start }) => { if (start) onChooseEndStart(start); setPickingStart(false); }} />}
      </View>}
    </>}

  </View>;
}
