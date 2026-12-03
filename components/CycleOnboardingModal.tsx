import { Modal, ScrollView, View, Pressable } from 'react-native';
import { useCycleData } from './CycleDataProvider';
import { Text } from './Themed';
import { CycleProfile } from './CycleProfile';
import { useAppTheme } from './ThemeProvider';
import type { CycleOnboarding } from '@/utils/onboarding';
export function CycleOnboardingModal({ visible, onClose }: { visible: boolean; onClose: () => void; onSave?: (answers: CycleOnboarding) => Promise<void> }) {
  const { theme } = useAppTheme();
  const { patchCycleSettings } = useCycleData();
  const dismiss = () => { void patchCycleSettings({ questionnaireStatus: 'skipped' }).catch(() => {}).finally(onClose); };
  return <Modal visible={visible} animationType="fade" transparent onRequestClose={dismiss}><View style={[{ flex: 1, backgroundColor: theme.colors.overlay, justifyContent: 'center', padding: theme.spacing.md }]}><ScrollView style={{ maxHeight: '90%', width: '100%', maxWidth: 560, alignSelf: 'center', borderRadius: theme.radius.card, backgroundColor: theme.colors.surface }} contentContainerStyle={{ padding: theme.spacing.lg }} keyboardShouldPersistTaps="handled"><Pressable accessibilityRole="button" accessibilityLabel="Close cycle profile" onPress={dismiss} style={{ minWidth: 44, minHeight: 44, alignSelf: 'flex-end', justifyContent: 'center', alignItems: 'center' }}><Text style={{color:theme.colors.text,fontSize:24}}>×</Text></Pressable>{visible && <CycleProfile onDone={onClose} />}</ScrollView></View></Modal>;
}
