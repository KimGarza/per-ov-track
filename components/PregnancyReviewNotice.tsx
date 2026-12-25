import { useState } from "react";
import { View } from "react-native";
import { ActionButton } from "./ActionButton";
import { ModalCloseButton } from "./ModalCloseButton";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { DecisionDialog } from "./DecisionDialog";

export function PregnancyReviewNotice({ opened, canStart, onKeep, onDismiss, onReplace }: {
  opened: string; canStart: boolean; onKeep: () => void; onDismiss: () => void;
  onReplace: (action: "archive" | "delete") => void;
}) {
  const { styles: g, theme } = useAppTheme();
  const [step, setStep] = useState<"choose" | "confirm">();
  return <View style={[g.stack, { marginBottom: theme.spacing.sm, borderBottomWidth: 1,
    borderColor: theme.colors.border, paddingBottom: theme.spacing.xs }]}>
    <View style={[g.row, { alignItems: "center" }]}>
      <Text style={[g.body, { flex: 1 }]} accessibilityLiveRegion="polite">
        You have an open report from {opened}. You can keep using it or start a separate report.
      </Text>
      <ModalCloseButton label="Dismiss report reminder" onPress={onDismiss} />
    </View>
    <View style={g.tagRow}>
      <ActionButton variant="quiet" onPress={onKeep}>Use this report</ActionButton>
      {canStart && <ActionButton variant="quiet" onPress={() => setStep("choose")}>Start a new report</ActionButton>}
    </View>
    {step === "choose" && <DecisionDialog title="What should happen to the previous report?"
      message="Your choice takes effect when you save the new report."
      choices={[
        { label: "Save previous report to history", onSelect: () => onReplace("archive") },
        { label: "Discard previous report", danger: true, onSelect: () => setStep("confirm") },
      ]} onCancel={() => setStep(undefined)} />}
    {step === "confirm" && <DecisionDialog title="Discard the previous report?"
      message="Its saved entries will be removed when you save the new report."
      confirmLabel="Discard previous report" onCancel={() => setStep("choose")} onConfirm={() => onReplace("delete")} />}
  </View>;
}
