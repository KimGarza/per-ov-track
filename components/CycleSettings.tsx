import { type CervicalMucus, type CycleKind, type DateRange, type PeriodFlow } from '@/utils/cycle';
import { recordedDates } from '@/utils/cycleSettings';
import { useState } from 'react';
import { Pressable, Switch, TextInput, View } from 'react-native';
import { ActionButton } from './ActionButton';
import { ClearCycleData } from './ClearCycleData';
import { useCycleData } from './CycleDataProvider';
import { CycleOptions } from './CycleOptions';
import { DateSelection } from './DateSelection';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { defaultOnboarding } from '@/utils/onboarding';
export function CycleSettings() {
  const {styles:g,theme}=useAppTheme();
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
    setBusy(true);setMessage('');try{await saveCycleSettings({...onboarding,cycleLength,periodLength,ovulationDay,useCustomLengths,predictionsEnabled:enabled,predictionStart:anchor??undefined});setMessage('Preferences saved. Tracked history is unchanged.');}catch{setMessage('Could not save preferences. Please try again.');}finally{setBusy(false);}
  };
  const reset=async()=>{const defaults=defaultOnboarding();setCycle('28');setPeriod('5');setOvulation('15');setEnabled(true);setBusy(true);setMessage('');try{await saveCycleSettings({...onboarding,...defaults,completed:onboarding.completed,cycleLength:28,periodLength:5,ovulationDay:15,predictionsEnabled:true,useCustomLengths:true});setMessage('Prediction preferences reset. Tracked history is unchanged.');}catch{setMessage('Could not reset preferences.');}finally{setBusy(false);}};
  const saveDates=async()=>{if(!range.start)return;setBusy(true);setMessage('');try{await saveRange(kind,range.start,range.end??range.start,kind==='menstrual'?{kind,flow}:kind==='ovulation'?{kind,mucus}:undefined);setRange({start:null,end:null});setMessage('Selected dates updated. Check-ins and journal entries were kept.');}catch{setMessage('Unable to update dates. Choose a range of one year or less and try again.');}finally{setBusy(false);}};
  const field=(label:string,value:string,set:(v:string)=>void,unit:string)=> <View key={label} style={[g.choiceRow,{minHeight:58,paddingVertical:8}]}><Text style={[g.body,{flex:1}]}>{label}</Text><TextInput accessibilityLabel={label} keyboardType="number-pad" maxLength={2} value={value} editable={!busy} onChangeText={set} style={[g.input,{width:76,padding:8,textAlign:'center'}]}/><Text style={g.caption}>{unit}</Text></View>;
  return <View style={g.stack}>
    <View style={[g.card,{gap:14}]}><Text style={g.sectionHeading}>Prediction preferences</Text>
      {field('Typical cycle length',cycle,setCycle,'days')}{field('Typical period length',period,setPeriod,'days')}{field('Typical ovulation timing',ovulation,setOvulation,'cycle day')}
      <Text style={g.caption}>Ovulation timing is an estimate counted from cycle day 1, the first day of a period.</Text>
      <View style={[g.choiceRow,{minHeight:64}]}><View style={{flex:1,gap:3}}><Text style={g.body}>Show predicted dates</Text><Text style={g.caption}>Estimated periods and fertile windows on your calendar.</Text></View><Switch accessibilityLabel="Show predicted dates" value={enabled} disabled={busy} onValueChange={setEnabled} trackColor={{false:theme.colors.border,true:theme.colors.primary}} thumbColor={theme.colors.surface}/></View>
      <ActionButton variant="primary" disabled={busy} onPress={()=>{void persist();}}>Save preferences</ActionButton>
      <View style={{borderTopWidth:1,borderColor:theme.colors.border,paddingTop:12}}><ActionButton disabled={busy} onPress={()=>{void reset();}}>↻  Reset to default</ActionButton></View>
    </View>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:section==='dates'}} onPress={()=>setSection(value=>value==='dates'?null:'dates')} style={g.choiceRow}><Text style={[g.body,{flex:1}]}>Edit period / ovulation dates</Text><Text style={g.body}>⌄</Text></Pressable>
    {section==='dates'&&<View style={g.card}>
      <View style={g.tagRow}>{([{value:'menstrual',label:'Period'},{value:'ovulation',label:'Ovulation'},{value:null,label:'Remove markings'}] as const).map(option=><Pressable key={option.label} accessibilityRole="button" accessibilityState={{selected:kind===option.value}} disabled={busy} onPress={()=>setKind(option.value)} style={[g.tag,kind===option.value&&g.tagSelected,{borderRadius:12}]}><Text style={g.tagText}>{option.label}</Text></Pressable>)}</View>
      {kind&&<CycleOptions kind={kind} flow={flow} mucus={mucus} onFlow={setFlow} onMucus={setMucus} disabled={busy}/>}
      <DateSelection earliest={recordedDates(data)[0]} value={range} onChange={setRange}/><Text style={g.caption}>Replaces markings on the selected dates only. Notes and journal entries are kept.</Text>
      <ActionButton disabled={busy||!range.start} onPress={()=>{void saveDates();}}>Save selected dates</ActionButton>
    </View>}
    <Pressable accessibilityRole="button" accessibilityState={{expanded:section==='predictions'}} onPress={()=>setSection(value=>value==='predictions'?null:'predictions')} style={g.choiceRow}><Text style={[g.body,{flex:1}]}>Prediction history</Text><Text style={g.body}>⌄</Text></Pressable>
    {section==='predictions'&&<View style={g.card}><Text style={g.body}>Choose when estimates begin. This keeps tracked history and changes only the prediction anchor.</Text><DateSelection single value={prediction} onChange={setPrediction}/><ActionButton disabled={busy||!prediction.start} onPress={()=>{if(prediction.start)void persist(prediction.start);}}>Set prediction start date</ActionButton>{onboarding.predictionStart&&<ActionButton disabled={busy} onPress={()=>{setPrediction({start:null,end:null});void persist(null,false);}}>Use full history again</ActionButton>}</View>}
    <ClearCycleData/>{!!message&&<Text accessibilityLiveRegion="polite" style={g.body}>{message}</Text>}
  </View>;
}
