import { useState } from "react";
import { ModalCloseButton } from "./ModalCloseButton";
import { View } from "react-native";
import { ActionButton } from "./ActionButton";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function DecisionDialog({ title, message, error, cancelLabel = "Cancel", confirmLabel = "Confirm", busy, onCancel, onConfirm, alternativeLabel, onAlternative, choices }: {
  title: string;
  message?: string;
  error?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
  choices?: readonly [{ label: string; onSelect: () => void }, { label: string; onSelect: () => void }];
  alternativeLabel?: string;
  onAlternative?: () => void;
}) {
  const [selection, setSelection] = useState(0);
  const { theme, styles: g } = useAppTheme();
  return <HistoryModal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onCancel(); }}>
    <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.md, backgroundColor: theme.colors.overlay }}>
      <View accessibilityViewIsModal style={[g.card, { width: "100%", maxWidth: 392, alignSelf: "center", padding: theme.spacing.md, gap: theme.spacing.sm }]}>
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <Text accessibilityRole="header" style={[g.sectionHeading, { flex: 1 }]}>{title}</Text>
          {choices && <ModalCloseButton label="Cancel" disabled={busy} onPress={onCancel} />}
        </View>
        {message && <Text style={g.body}>{message}</Text>}
        {error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
        {choices ? <View style={{ alignItems: "center", gap: theme.spacing.sm }}>
          {choices.map((choice, index) => <ActionButton key={choice.label} disabled={busy} style={{ alignSelf: "center" }}
            selected={selection === index} variant={selection === index ? "primary" : "outline"}
            onPress={() => setSelection(index)}>{choice.label}</ActionButton>)}
          <ActionButton disabled={busy} style={{ alignSelf: "center" }} onPress={() => choices[selection].onSelect()}>Confirm</ActionButton>
        </View> : <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: theme.spacing.sm }}>
          <ActionButton variant="quiet" disabled={busy} onPress={onCancel}>{cancelLabel}</ActionButton>
          {alternativeLabel && onAlternative && <ActionButton disabled={busy} onPress={onAlternative}>{alternativeLabel}</ActionButton>}
          {onConfirm && <ActionButton disabled={busy} onPress={onConfirm}>{confirmLabel}</ActionButton>}
        </View>}
      </View>
    </View>
  </HistoryModal>;
}
