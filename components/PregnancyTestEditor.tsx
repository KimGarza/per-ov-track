import { Pressable, View } from "react-native";
import { pregnancyTestTypes, type PregnancyTest } from "@/utils/onboarding";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Dropdown } from "./Dropdown";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export type TestDraft = {
  index?: number;
  id: string;
  day: string;
  result?: PregnancyTest["result"];
  type?: PregnancyTest["type"];
};
export const testResultLabels = { positive: "Positive", negative: "Negative", unclear: "Unclear / invalid" } as const;
export function PregnancyTestEditor({ testDraft, setTestDraft, today, busy, testError, closeTest, saveTest }: {
  testDraft: TestDraft;
  setTestDraft: (draft: TestDraft) => void;
  today: string;
  busy: boolean;
  testError: boolean;
  closeTest: () => void;
  saveTest: () => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const insetDivider = { borderTopWidth: 1, borderColor: theme.colors.border, opacity: 0.55, marginHorizontal: 8 };
  return <View style={[g.card, g.stack]}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <View style={{ flex: 1, minWidth: 130 }}>
        {<DatePickerField label="Test date" value={testDraft.day} initialDate={today} maxDate={today} disabled={busy} onChange={day => setTestDraft({ ...testDraft, day: day ?? "" })} />}
      </View>
      <View style={{ flex: 1, minWidth: 130, gap: theme.spacing.xs }}>
        <Text style={g.label}>Test type</Text>
        <Dropdown label="Test type" value={testDraft.type ?? "digital"} disabled={busy} compact
          options={(Object.keys(pregnancyTestTypes) as (keyof typeof pregnancyTestTypes)[]).map(value => ({ value, label: pregnancyTestTypes[value] }))}
          onChange={type => setTestDraft({ ...testDraft, type })} />
      </View>
    </View>
    <View style={insetDivider} />
    <Text style={g.label}>Test results</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel="Test results"
      style={[g.tagRow, { justifyContent: "space-between" }]}>
      {(["negative", "positive", "unclear"] as const).map(result => {
        const selected = testDraft.result === result;
        const accent = selected ? theme.colors.primaryAction : theme.colors.text;
        return <Pressable key={result} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: busy }}
          disabled={busy} onPress={() => setTestDraft({ ...testDraft, result })}
          style={{ flexDirection: "row", gap: 6, alignItems: "center", minHeight: 44 }}>
          <View style={{ borderWidth: 1.5, borderColor: accent, width: 16, height: 16, borderRadius: 8,
            alignItems: "center", justifyContent: "center" }}>
            {selected && <View style={{ backgroundColor: accent, width: 10, height: 10, borderRadius: 5 }} />}
          </View>
          <Text style={g.body}>{testResultLabels[result]}</Text>
          <View accessible={false} style={{ flexDirection: "row", justifyContent: "center", gap: 5,
            borderWidth: 1, borderColor: theme.colors.text, borderRadius: 8, width: 35, height: 14 }}>
            {(result === "negative" ? [0] : [0, 1]).map(line =>
              <View key={line} style={{ width: 2, backgroundColor: "#D34C75", opacity: result === "unclear" ? 0.35 : 1 }} />)}
          </View>
        </Pressable>;
      })}
    </View>
    <View style={insetDivider} />
    {testError && <Text accessibilityRole="alert" style={g.errorText}>
      {!testDraft.day || testDraft.day > today ? "Choose a test date through today." : "Select a test result to save this test."}
    </Text>}
    <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={closeTest}>Cancel</ActionButton>
      <ActionButton variant="primary" disabled={busy} onPress={saveTest}>Save changes</ActionButton>
    </View>
  </View>;
}
