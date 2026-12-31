import { CardContour } from "./DecorativeFrame";
import { VelvetSurface } from "./FaithBackdrop";
import { ModalCloseButton } from "./ModalCloseButton";
import { HistoryModal } from "./HistoryModal";
import { BackButton } from "./SurfacePage";
import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { Animated, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/Themed';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from './ThemeProvider';

export function EditSheet({ title, onClose, busy, footer, children, primary = false, embedded = false, dateHeader = false, eyebrow, onBack, historyDepth, titleSuffix, titleIcon, headerAction, aboveTitle, editMode = false }: PropsWithChildren<{ title: string; onClose: () => void; busy?: boolean; footer?: ReactNode; primary?: boolean; embedded?: boolean; dateHeader?: boolean; eyebrow?: string; onBack?: () => void; historyDepth?: number; titleSuffix?: ReactNode; titleIcon?: ReactNode; headerAction?: ReactNode; aboveTitle?: ReactNode; editMode?: boolean }>) {
  const { name, theme, styles: g } = useAppTheme();
  const { height } = useWindowDimensions();
  const [drag] = useState(() => new Animated.Value(0));
  const dismissSwipe = Gesture.Pan().enabled(!busy).activeOffsetY(14).failOffsetX([-30, 30]).runOnJS(true)
    .onStart(() => { drag.stopAnimation(); })
    .onUpdate(event => { if (dateHeader) drag.setValue(Math.max(0, event.translationY)); })
    .onEnd((event, success) => {
      const dismiss = success && (event.translationY > 75 || event.translationY > 25 && event.velocityY > 650);
      if (!dateHeader) { if (dismiss) onClose(); return; }
      Animated.spring(drag, { toValue: dismiss ? height : 0, damping: 23, stiffness: 220,
        overshootClamping: true, useNativeDriver: Platform.OS !== "web" }).start(({ finished }) => {
        if (finished && dismiss) { drag.setValue(0); onClose(); }
      });
    });
  const content = <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.overlay }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'center', padding: theme.spacing.sm }}>
        <Pressable accessible={false} importantForAccessibility="no" tabIndex={-1} disabled={busy} onPress={onClose} style={StyleSheet.absoluteFill} />
        <Animated.View accessibilityViewIsModal onAccessibilityEscape={() => { if (!busy) onClose(); }} style={[g.card, { width: '100%', maxWidth: theme.layout.maxWidth, alignSelf: 'center', maxHeight: '95%', height: primary ? '90%' : undefined, padding: theme.spacing.md, transform: [{ translateY: drag }] }, editMode && { borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.text }]}>
          <VelvetSurface rounded />
          {dateHeader && name === 'grace' && <CardContour strengthened />}
          {editMode && <Text style={[g.eyebrow, { textAlign: "center", marginBottom: theme.spacing.xs }]}>EDIT MODE</Text>}
          {aboveTitle}
          {onBack && <View style={{ alignSelf: "flex-start" }}><BackButton onPress={() => { if (!busy) onBack(); }} /></View>}
          <GestureDetector gesture={dismissSwipe}><View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
            <View style={{ flex: 1, gap: theme.spacing.xs, ...(dateHeader && { paddingHorizontal: 44 }) }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
                <Text accessibilityRole="header" style={[dateHeader ? g.dateHeading : [g.heading, { fontSize: 30 }],
                  titleIcon ? { flexShrink: 1 } : { flex: 1 }, dateHeader && { textAlign: "center", color: theme.colors.text }]}>{title}{titleSuffix}</Text>
                {titleIcon}
              </View>
              {eyebrow && <Text style={[g.eyebrow, { textAlign: dateHeader ? 'center' : 'left' }, dateHeader && { color: theme.colors.text }]}>{eyebrow}</Text>}
            </View>
            {headerAction}
            <View style={dateHeader ? { position: "absolute", top: 0, right: 0 } : undefined}><ModalCloseButton label="Close editor" disabled={busy} onPress={onClose} /></View>
          </View></GestureDetector>
          <ScrollView style={primary ? { flex: 1 } : { flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', minWidth: 0, paddingLeft: dateHeader ? 3 : 0, paddingRight: dateHeader ? 7 : 4, paddingBottom: theme.spacing.sm }}>{children}</ScrollView>
          {footer && <View style={{ marginTop: theme.spacing.sm }}>{footer}</View>}
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>;
  return embedded ? content : <HistoryModal visible transparent historyDepth={historyDepth} animationType="fade" onRequestClose={() => { if (!busy) (onBack ?? onClose)(); }}><GestureHandlerRootView style={{ flex: 1 }}>{content}</GestureHandlerRootView></HistoryModal>;
}
