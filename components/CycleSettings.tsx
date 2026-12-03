import { useState } from 'react';
import { View } from 'react-native';
import { useCycleData } from './CycleDataProvider';
import { useAppTheme } from './ThemeProvider';
import { ActionButton } from './ActionButton';
import { Text } from './Themed';
import { CycleProfile } from './CycleProfile';
import { ClearCycleData } from './ClearCycleData';
import { analyzeCycles } from '@/utils/cycleInsights';
import { dateKey } from '@/utils/cycle';
export function CycleSettings() {
  const { ready, data, onboarding, saveCycleSettings } = useCycleData();
  const { styles: g } = useAppTheme();
  const [editing, setEditing] = useState(false), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  if (!ready) return <Text style={g.body}>Loading your saved cycle settings…</Text>;
  const insights = analyzeCycles(data, dateKey(new Date()), onboarding);
  const suggestion = insights.completedCycles >= 3 && insights.cycleLength !== onboarding.cycleLength;
  return <View style={g.stack}>
    {editing ? <CycleProfile onDone={() => setEditing(false)} /> : <View style={[g.card, g.stack]}><Text style={g.sectionHeading}>Cycle profile &amp; estimates</Text><Text style={g.body}>Typical cycle: {onboarding.cycleLength} days{onboarding.cycleLengthKnown === false || !onboarding.completed ? ' · starting assumption' : ''}. Bleeding duration: {onboarding.periodLength} days.</Text><Text style={g.caption}>Estimates follow reported starts and your preferences. Missing days never end a period or create a new one.</Text><ActionButton onPress={() => setEditing(true)}>{onboarding.completed ? 'Edit cycle profile' : 'Continue cycle profile'}</ActionButton></View>}
    {suggestion && <View style={[g.card, g.stack]}><Text style={g.body}>Your reported period starts suggest a typical cycle of {insights.cycleLength} days. Your current preference stays unchanged unless you accept.</Text><ActionButton disabled={busy} onPress={() => { setBusy(true); void saveCycleSettings({ ...onboarding, cycleLength: insights.cycleLength, cycleLengthKnown: true }).catch(() => setMessage('Could not save the suggested length.')).finally(() => setBusy(false)); }}>Use {insights.cycleLength} days</ActionButton></View>}
    {!editing && <ClearCycleData />}{!!message && <Text accessibilityRole="alert" style={g.body}>{message}</Text>}
  </View>;
}
