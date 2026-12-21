import { HistoryModal } from "./HistoryModal";
import { BackButton } from "./SurfacePage";
import type { PropsWithChildren, ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from './ThemeProvider';

export function EditSheet({ title, onClose, busy, footer, children, primary = false, embedded = false, dateHeader = false, eyebrow, onBack, historyDepth }: PropsWithChildren<{ title: string; onClose: () => void; busy?: boolean; footer?: ReactNode; primary?: boolean; embedded?: boolean; dateHeader?: boolean; eyebrow?: string; onBack?: () => void; historyDepth?: number }>) {
  const { theme, styles: g } = useAppTheme();
  const content = <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.overlay }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'center', padding: theme.spacing.sm }}>
        <Pressable accessible={false} importantForAccessibility="no" tabIndex={-1} disabled={busy} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal onAccessibilityEscape={() => { if (!busy) onClose(); }} style={[g.card, { width: '100%', maxWidth: theme.layout.maxWidth, alignSelf: 'center', maxHeight: '95%', minHeight: primary ? '80%' : undefined, padding: theme.spacing.md }]}>
          {onBack && <View style={{ alignSelf: "flex-start" }}><BackButton onPress={() => { if (!busy) onBack(); }} /></View>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
            <View style={{ flex: 1, gap: theme.spacing.xs }}>
              <Text accessibilityRole="header" style={dateHeader ? g.dateHeading : [g.heading, { fontSize: 30 }]}>{title}</Text>
              {eyebrow && <Text style={[g.eyebrow, { textAlign: dateHeader ? 'center' : 'left' }]}>{eyebrow}</Text>}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close editor" disabled={busy} onPress={onClose} style={{ padding: theme.spacing.sm, minWidth: theme.layout.touchTarget, minHeight: theme.layout.touchTarget, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.colors.text, fontSize: 26 }}>×</Text></Pressable>
          </View>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', minWidth: 0, paddingRight: 4, paddingBottom: theme.spacing.sm }}>{children}</ScrollView>
          {footer && <View style={{ marginTop: theme.spacing.sm }}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>;
  return embedded ? content : <HistoryModal visible transparent historyDepth={historyDepth} animationType="fade" onRequestClose={() => { if (!busy) (onBack ?? onClose)(); }}>{content}</HistoryModal>;
}
