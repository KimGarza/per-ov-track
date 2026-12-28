import { useState, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { ModalCloseButton } from "./ModalCloseButton";
import { ActionButton } from "./ActionButton";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

type Choice = { label: string; description?: string; icon?: (color: string) => ReactNode; danger?: boolean; onSelect: () => void };

export function DialogChoiceTiles({ choices, selected, busy, compact, square, illustrated }: { choices: readonly Choice[]; selected?: number; busy?: boolean; compact?: boolean; square?: boolean; illustrated?: boolean }) {
  const { theme, styles: g } = useAppTheme();
  const { width } = useWindowDimensions();
  return <View style={{ flexDirection: !square && width < 360 ? "column" : "row", alignItems: "stretch", gap: theme.spacing.sm }}>
    {choices.map(({ label, description, icon, danger, onSelect }, index) =>
      <Pressable key={label} accessibilityRole={selected === undefined ? "button" : "radio"}
        accessibilityState={{ checked: selected === undefined ? undefined : selected === index, disabled: !!busy }}
        disabled={busy} onPress={onSelect}
        style={[g.card, { flex: 1, minHeight: 104, padding: theme.spacing.sm, justifyContent: "center", gap: theme.spacing.xs },
          compact && { minHeight: 88, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs },
          square && { aspectRatio: 1, minHeight: 0, padding: theme.spacing.sm, gap: theme.spacing.sm },
          !illustrated && danger && { borderColor: theme.colors.danger },
          !illustrated && (selected === index || !square && selected === undefined && !danger) && { backgroundColor: theme.colors.roseWash },
          !illustrated && selected === index && { borderWidth: 2 },
          illustrated && { minHeight: 124, alignItems: "center", paddingHorizontal: theme.spacing.md,
            backgroundColor: selected === index ? theme.colors.primaryAction : theme.colors.surface } ]}>
        <Text style={[g.label, square && { textAlign: "center", position: "absolute", top: 8, left: 5, right: 5 }, !illustrated && danger && { color: theme.colors.danger },
          illustrated && { textAlign: "center", color: selected === index ? theme.colors.primaryActionText : theme.colors.text }]}>{label}{selected === index ? " ✓" : ""}</Text>
        {icon?.(selected === index ? theme.colors.primaryActionText : theme.colors.text)}
        {description && <Text style={[g.caption, square && { fontStyle: "italic", textAlign: "center", marginTop: 22 }]}>{description}</Text>}
      </Pressable>)}
  </View>;
}

export function DecisionFrame({ title, busy, onCancel, children, wide }: {
  title: string; busy?: boolean; onCancel: () => void; children: ReactNode; wide?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  return <HistoryModal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onCancel(); }}>
    <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.md, backgroundColor: theme.colors.overlay }}>
      <View accessibilityViewIsModal style={[g.card, { width: "100%", maxWidth: wide ? 500 : 392,
        alignSelf: "center", paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, gap: theme.spacing.sm }]}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text accessibilityRole="header" style={[g.sectionHeading, { flex: 1 }]}>{title}</Text>
          <ModalCloseButton label="Close dialog" disabled={busy} onPress={onCancel} />
        </View>
        {children}
      </View>
    </View>
  </HistoryModal>;
}

export function DecisionDialog({ title, message, error, cancelLabel = "Cancel", confirmLabel = "Confirm", busy, onCancel, onConfirm, alternativeLabel, onAlternative, choices, tiles, illustratedTiles }: {
  title: string; message?: string; error?: string; cancelLabel?: string; confirmLabel?: string; busy?: boolean;
  onCancel: () => void; onConfirm?: () => void; choices?: readonly [Choice, Choice]; tiles?: boolean; illustratedTiles?: boolean;
  alternativeLabel?: string; onAlternative?: () => void;
}) {
  const [selection, setSelection] = useState(0);
  const { theme, styles: g } = useAppTheme();
  return <DecisionFrame title={title} busy={busy} onCancel={onCancel} wide={tiles}>
    {message && <Text style={g.body}>{message}</Text>}
    {error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
    {choices && (tiles
      ? <DialogChoiceTiles choices={choices.map((choice, index) => ({ ...choice, onSelect: () => setSelection(index) }))} selected={selection} busy={busy} illustrated={illustratedTiles} />
      : <View style={{ alignItems: "center", gap: theme.spacing.sm }}>
        {choices.map((choice, index) => <ActionButton key={choice.label} disabled={busy} style={{ alignSelf: "center" }}
          selected={selection === index} variant={selection === index ? "primary" : "outline"}
          onPress={() => setSelection(index)}>{choice.label}</ActionButton>)}
      </View>)}
    <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: theme.spacing.sm }}>
      {alternativeLabel && onAlternative && <ActionButton disabled={busy} onPress={onAlternative}>{alternativeLabel}</ActionButton>}
      {choices ? <ActionButton variant={choices[selection].danger ? "danger" : "primary"} disabled={busy}
        onPress={choices[selection].onSelect}>{confirmLabel}</ActionButton>
        : onConfirm && <ActionButton disabled={busy} onPress={onConfirm}>{confirmLabel}</ActionButton>}
      <ActionButton variant="quiet" disabled={busy} onPress={onCancel}>{cancelLabel}</ActionButton>
    </View>
  </DecisionFrame>;
}
