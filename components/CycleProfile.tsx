import { DraftReview } from './DraftReview';
import { useRef, useState } from 'react';
import { Pressable, Switch, TextInput, View } from 'react-native';
import { Text } from './Themed';
import { ActionButton } from './ActionButton';
import { useAppTheme } from './ThemeProvider';
import { useCycleData } from './CycleDataProvider';
import { useRecordDraft } from '@/hooks/useRecordDraft';
import { parseDate, dateKey } from '@/utils/cycle';
import { type CycleOnboarding } from '@/utils/onboarding';
export function CycleProfile({ onDone }: { onDone?: () => void }) {
  const { styles: g, theme } = useAppTheme();
  const { onboarding, saveCycleSettings, saveOnboarding, patchCycleSettings, ready } = useCycleData();
  const draft = useRecordDraft<CycleOnboarding>('cycle-profile', onboarding, ready);
  const [step, setStep] = useState(onboarding.questionnaireStep ?? 0);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const locked = useRef(false);
  const value = draft.value;
  const change = (patch: Partial<CycleOnboarding>) => draft.setValue(p => ({ ...p, ...patch, profileVersion: 2 }));
  const choices = <T extends string>(label: string, selected: T | undefined, options: readonly [T, string][], set: (v: T) => void) => <View style={g.formSection}><Text style={g.label}>{label}</Text><View style={g.tagRow}>{options.map(([v, text]) => <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: selected === v, disabled: busy || !draft.ready }} disabled={busy || !draft.ready} onPress={() => set(v)} style={[g.tag, selected === v && g.tagSelected]}><Text style={g.tagText}>{selected === v ? '✓ ' : ''}{text}</Text></Pressable>)}</View></View>;
  const toggle = (label: string, checked: boolean | undefined, set: (v: boolean) => void) => <View style={g.choiceRow}><Text style={[g.body, { flex: 1 }]}>{label}</Text><Switch accessibilityLabel={label} value={!!checked} onValueChange={set} disabled={busy || !draft.ready} trackColor={{ true: theme.colors.primary, false: theme.colors.border }} /></View>;
  const save = async (action: 'next' | 'skip' | 'finish') => {
    if (locked.current || !draft.ready) return;
    locked.current = true; setBusy(true); setError('');
    try {
      if (action === 'skip') { await patchCycleSettings({ questionnaireStatus: 'skipped', questionnaireStep: step, noticeDismissed: false }); onDone?.(); return; }
      if (!Number.isInteger(value.cycleLength) || value.cycleLength < 15 || value.cycleLength > 90 || !Number.isInteger(value.periodLength) || value.periodLength < 1 || value.periodLength > 20) throw new Error('Use 15–90 cycle days and 1–20 bleeding days, or choose Not sure.');
      if (value.lastPeriodStart) { parseDate(value.lastPeriodStart); if (value.lastPeriodStart > dateKey(new Date())) throw new Error('Choose a period start on or before today.'); }
      draft.assertUnchanged();
      const next = { ...value, profileVersion: 2 as const, questionnaireStep: action === 'next' ? step + 1 : step, questionnaireStatus: action === 'finish' ? 'completed' as const : 'partial' as const, completed: action === 'finish', noticeDismissed: false };
      if (action === 'finish') await saveOnboarding(next); else await saveCycleSettings(next);
      await draft.clear(next);
      if (action === 'next') { setStep(n => n + 1); } else onDone?.();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your cycle profile.'); }
    finally { locked.current = false; setBusy(false); }
  };
  return <View style={g.stack}>
<DraftReview draft={draft}><Text style={g.body}>Typical cycle: {onboarding.cycleLength} days · bleeding: {onboarding.periodLength} days · latest reported start: {onboarding.lastPeriodStart ?? 'Unknown'}</Text></DraftReview>
    <Text style={g.heading}>Help us understand your cycle</Text><Text style={g.caption}>Optional · {step + 1} of 4. Answer what you know; you can change this in Cycle Settings.</Text>
    {step === 0 && <>
      {choices('What would you like help with?', value.trackingGoal, [['understand','Understand my cycle'],['symptoms','Track symptoms'],['conceive','Trying to conceive'],['other','Something else']], v => change({ trackingGoal: v }))}
      {choices('How predictable are your periods?', value.regularity, [['regular','Usually predictable'],['variable','Varies'],['unknown','Not sure']], v => change({ regularity: v }))}
    </>}
    {step === 1 && <>
      {toggle('I know my typical cycle length', value.cycleLengthKnown, v => change({ cycleLengthKnown: v, ...(!v ? { cycleLength: 28 } : {}) }))}
      {value.cycleLengthKnown ? <TextInput accessibilityLabel="Typical cycle length" keyboardType="number-pad" value={String(value.cycleLength)} onChangeText={s => change({ cycleLength: Number(s), ovulationDay: undefined })} editable={!busy} style={g.input} maxLength={2} /> : <Text style={g.caption}>If estimates become available, 28 days is a starting assumption, not a measured cycle length.</Text>}
      {toggle('I know my typical bleeding duration', value.periodLengthKnown, v => change({ periodLengthKnown: v, ...(!v ? { periodLength: 5 } : {}) }))}
      {value.periodLengthKnown && <TextInput accessibilityLabel="Typical bleeding duration" keyboardType="number-pad" value={String(value.periodLength)} onChangeText={s => change({ periodLength: Number(s) })} editable={!busy} style={g.input} maxLength={2} />}
      {choices('Typical flow', value.typicalFlow, [['light','Light'],['normal','Moderate'],['heavy','Heavy'],['varies','Varies'],['unknown','Not sure']], v => change({ typicalFlow: v }))}
    </>}
    {step === 2 && <>
      {choices('Contraception', value.contraception, [['none','None'],['hormonal','Hormonal'],['nonhormonal','Nonhormonal'],['stopped','Recently stopped'],['unknown','Prefer not to say / unsure']], v => change({ contraception: v }))}
      {value.contraception && value.contraception !== 'none' && <TextInput accessibilityLabel="Contraception method (optional)" placeholder="Method, if you want to share" value={value.contraceptiveMethod ?? ''} onChangeText={s => change({ contraceptiveMethod: s })} editable={!busy} style={g.input} maxLength={100} />}
      {toggle('Currently pregnant', value.pregnant ?? value.pregnancyIntent === 'pregnant', v => change({ pregnant: v, pregnancyIntent: v ? 'pregnant' : 'unsure' }))}
      {toggle('Postpartum', value.postpartum, v => change({ postpartum: v }))}
      {toggle('Breastfeeding', value.breastfeeding, v => change({ breastfeeding: v }))}
      <Text style={g.caption}>These are optional. Pregnancy, postpartum, and hormonal contraception use bleeding tracking without ordinary recurring cycle predictions.</Text>
    </>}
    {step === 3 && <>
      <Text style={g.body}>Do you know a recent period start?</Text><TextInput accessibilityLabel="Recent period start" placeholder="YYYY-MM-DD, or leave blank" value={value.lastPeriodStart ?? ''} onChangeText={s => change({ lastPeriodStart: s || undefined })} editable={!busy} maxLength={10} style={g.input} />
      {toggle('This date is approximate', value.lastPeriodApproximate, v => change({ lastPeriodApproximate: v }))}
      {toggle('Show estimates when enough information is available', value.predictionsEnabled !== false, v => change({ predictionsEnabled: v }))}
      <Text style={g.caption}>Missing entries stay unknown. Estimates never become recorded periods automatically. No date is required to use tracking.</Text>
    </>}
    {!!(error || draft.error) && <Text accessibilityRole="alert" style={g.errorText}>{error || draft.error}</Text>}
    <View style={g.row}>{step > 0 && <ActionButton disabled={busy} onPress={() => setStep(n => n - 1)}>Back</ActionButton>}<ActionButton variant="primary" disabled={busy || !draft.ready} onPress={() => { void save(step === 3 ? 'finish' : 'next'); }}>{busy ? 'Saving…' : step === 3 ? 'Finish cycle profile' : 'Continue'}</ActionButton></View>
    <ActionButton disabled={busy || !draft.ready} onPress={() => { void save('skip'); }}>Skip for now</ActionButton>
  </View>;
}
