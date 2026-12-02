import { recordedDates } from '@/utils/cycleSettings';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { useCycleData } from './CycleDataProvider';
import { ClearCycleData } from './ClearCycleData';
import { DateSelection } from './DateSelection';
import { ActionButton } from './ActionButton';
import { CycleOptions } from './CycleOptions';
import { type CycleKind, type DateRange, type PeriodFlow, type CervicalMucus } from '@/utils/cycle';
export function CycleSettings() {
  const {styles:g}=useAppTheme();
  const {data,onboarding,saveCycleSettings,saveRange}=useCycleData();
  const [cycle,setCycle]=useState(String(onboarding.cycleLength)),[period,setPeriod]=useState(String(onboarding.periodLength)),[ovulation,setOvulation]=useState(String(onboarding.ovulationDay??onboarding.cycleLength-13));
  const [enabled,setEnabled]=useState(onboarding.predictionsEnabled??onboarding.pregnancyIntent!=='pregnant');
  const [section,setSection]=useState<'dates'|'predictions'|null>(null);
  const [prediction,setPrediction]=useState<DateRange>({start:onboarding.predictionStart??null,end:null});
  const [range,setRange]=useState<DateRange>({start:null,end:null});
  const [kind,setKind]=useState<CycleKind|null>('menstrual');
  const [flow,setFlow]=useState<PeriodFlow>(),[mucus,setMucus]=useState<CervicalMucus>();
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const persist=async(anchor: string | null=onboarding.predictionStart??null,useCustomLengths=true)=>{
    const cycleLength=Number(cycle),periodLength=Number(period),ovulationDay=Number(ovulation);
    if(!Number.isInteger(cycleLength)||cycleLength<21||cycleLength>45||!Number.isInteger(periodLength)||periodLength<1||periodLength>10||!Number.isInteger(ovulationDay)||ovulationDay<1||ovulationDay>cycleLength){setMessage('Use 21–45 cycle days, 1–10 period days, and an ovulation day within your cycle.');return;}
    setBusy(true);setMessage('');
    try{await saveCycleSettings({...onboarding,cycleLength,periodLength,ovulationDay,useCustomLengths,predictionsEnabled:enabled,predictionStart:anchor??undefined});setMessage('Cycle preferences saved. Historical records are unchanged.');}catch{setMessage('Could not save preferences. Please try again.');}finally{setBusy(false);}
  };
  const saveDates=async()=>{
    if(!range.start)return;setBusy(true);setMessage('');
    try{await saveRange(kind,range.start,range.end??range.start,kind==='menstrual'?{kind,flow}:kind==='ovulation'?{kind,mucus}:undefined);setRange({start:null,end:null});setMessage('Selected dates updated. Check-ins and journal entries were kept.');}catch{setMessage('Unable to update dates. Choose a range of one year or less and try again.');}finally{setBusy(false);}
  };
  return <View style={g.stack}>
    <View style={g.formSection}><Text style={g.sectionHeading}>Your cycle</Text>
      <View style={[g.row,{flexWrap:'wrap'}]}>{[{label:'Typical cycle (days)',value:cycle,set:setCycle},{label:'Period (days)',value:period,set:setPeriod},{label:'Ovulation (cycle day)',value:ovulation,set:setOvulation}].map(field=><View key={field.label} style={{flexGrow:1,flexBasis:130,minWidth:0,gap:8}}><Text style={g.label}>{field.label}</Text><TextInput accessibilityLabel={field.label} keyboardType="number-pad" maxLength={2} value={field.value} editable={!busy} onChangeText={field.set} style={g.input}/></View>)}</View>
      <Text style={g.caption}>Cycle day 1 is the first day of a period. Anticipated ovulation is an estimate, not a confirmed observation.</Text>
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked:enabled}} disabled={busy} onPress={()=>setEnabled(value=>!value)} style={g.tag}><Text style={g.tagText}>{enabled?'✓':'○'} Show anticipated dates</Text></Pressable>
      <ActionButton disabled={busy} variant="primary" onPress={()=>{void persist();}}>Save cycle preferences</ActionButton>
    </View>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:section==='dates'}} onPress={()=>setSection(value=>value==='dates'?null:'dates')} style={g.choiceRow}><Text style={[g.body,{flex:1}]}>Edit period / ovulation dates</Text><Text style={g.body}>⌄</Text></Pressable>
    {section==='dates'&&<View style={g.formSection}>
      <View style={g.tagRow}>{([{value:'menstrual',label:'Period'},{value:'ovulation',label:'Ovulation'},{value:null,label:'Remove markings'}] as const).map(option=><Pressable key={option.label} accessibilityRole="button" accessibilityState={{selected:kind===option.value}} disabled={busy} onPress={()=>setKind(option.value)} style={[g.tag,kind===option.value&&g.tagSelected]}><Text style={g.tagText}>{option.label}</Text></Pressable>)}</View>
      {kind&&<CycleOptions kind={kind} flow={flow} mucus={mucus} onFlow={setFlow} onMucus={setMucus} disabled={busy}/>}
      <DateSelection earliest={recordedDates(data)[0]} value={range} onChange={setRange}/>
      <Text style={g.caption}>Replaces markings on the selected dates only. Notes and journal entries are kept.</Text>
      <ActionButton disabled={busy||!range.start} onPress={()=>{void saveDates();}}>Save selected dates</ActionButton>
    </View>}
    <Pressable accessibilityRole="button" accessibilityState={{expanded:section==='predictions'}} onPress={()=>setSection(value=>value==='predictions'?null:'predictions')} style={g.choiceRow}><Text style={[g.body,{flex:1}]}>Refresh anticipated dates</Text><Text style={g.body}>⌄</Text></Pressable>
    {section==='predictions'&&<View style={g.formSection}>
      <Text style={g.body}>Keep your history and choose a new starting point for estimates. Earlier records will no longer influence these predictions.</Text>
      <DateSelection single value={prediction} onChange={setPrediction}/>
      <ActionButton disabled={busy||!prediction.start} onPress={()=>{if(prediction.start)void persist(prediction.start);}}>Use this starting point</ActionButton>
      {onboarding.predictionStart&&<ActionButton disabled={busy} onPress={()=>{setPrediction({start:null,end:null});void persist(null,false);}}>Use full history again</ActionButton>}
    </View>}
    <ClearCycleData/>
    {!!message&&<Text accessibilityLiveRegion="polite" style={g.body}>{message}</Text>}
  </View>;
}
