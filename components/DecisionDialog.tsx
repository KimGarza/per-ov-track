import { View } from "react-native";
import { ActionButton } from "./ActionButton";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function DecisionDialog({ title, message, error, cancelLabel = "Cancel", confirmLabel = "Confirm", busy, onCancel, onConfirm, alternativeLabel, onAlternative }: {
  title: string;
  message?: string;
  error?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  alternativeLabel?: string;
  onAlternative?: () => void;
}) {
  const { theme, styles: g } = useAppTheme();
  return <HistoryModal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onCancel(); }}>
    <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.md, backgroundColor: theme.colors.overlay }}>
      <View accessibilityViewIsModal style={[g.card, { width: "100%", maxWidth: 392, alignSelf: "center", padding: theme.spacing.md, gap: theme.spacing.sm }]}>
        <Text accessibilityRole="header" style={g.sectionHeading}>{title}</Text>
        {message && <Text style={g.body}>{message}</Text>}
        {error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: theme.spacing.sm }}>
          <ActionButton variant="quiet" disabled={busy} onPress={onCancel}>{cancelLabel}</ActionButton>
          {alternativeLabel && onAlternative && <ActionButton disabled={busy} onPress={onAlternative}>{alternativeLabel}</ActionButton>}
          <ActionButton disabled={busy} onPress={onConfirm}>{confirmLabel}</ActionButton>
        </View>
      </View>
    </View>
  </HistoryModal>;
}
