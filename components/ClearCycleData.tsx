import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { useCycleData } from './CycleDataProvider';
import { useToday } from './useToday';
import { confirmedPeriodStarts } from '@/utils/cycleInsights';
import { clearRangeSummary } from '@/utils/clearCycleData';
import { recordedDates } from '@/utils/cycleSettings';
import { type DateRange } from '@/utils/cycle';
import { DateSelection } from './DateSelection';
import { ActionButton } from './ActionButton';
export function ClearCycleData() {
  const {data,resetCycleData,syncNow,ready}=useCycleData();
  const {styles:g}=useAppTheme();const today=useToday();
  const starts=confirmedPeriodStarts(data,today), dates=recordedDates(data);
  const current=starts.at(-1);
  const currentCount=current?clearRangeSummary(data,current,today).recordedDays:0;
  const [scope,setScope]=useState<'current'|'all'|'range'|null>(null);
  const [range,setRange]=useState<DateRange>({start:null,end:null});
  const [confirming,setConfirming]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [checking,setChecking]=useState(true);
  useEffect(()=>{
    let active=true;
    void Promise.resolve().then(async()=>{
      try{await syncNow();}catch{if(active)setMessage('Cloud records could not be checked. Counts reflect saved records on this device.');}
      finally{if(active)setChecking(false);}
    });
    return()=>{active=false;};
  },[syncNow]);
  const from=scope==='all'?null:scope==='current'?current:range.start;
  const through=scope==='range'?(range.end??range.start??today):today;
  const valid=!!scope&&(scope==='all'||!!from);
  const count=valid?clearRangeSummary(data,from??null,through):null;
  const choose=async(value:typeof scope)=>{
    setScope(value);setConfirming(false);setMessage('');setChecking(true);
    try{await syncNow();}catch{setMessage('Cloud records could not be refreshed. The count below reflects this device.');}finally{setChecking(false);}
  };
  const clear=async()=>{
    if(!valid||!count?.recordedDays||busy)return;
    setBusy(true);setMessage('');
    try{await resetCycleData(from??null,through);setScope(null);setRange({start:null,end:null});setConfirming(false);setMessage('Selected cycle data cleared.');}
    catch(error){setMessage(error instanceof Error?error.message:'Unable to clear data.');}finally{setBusy(false);}
  };
  return <View style={g.formSection}>
    <Text style={g.sectionHeading}>Clear cycle data</Text>
    <Text style={g.caption}>Choose what to clear. Nothing is selected or deleted automatically.</Text>
    {checking&&<Text style={g.caption}>Checking saved cycle data…</Text>}
    {([{id:'current',label:'Current cycle',detail:currentCount?`${current} → today · ${currentCount} recorded days`:'Unavailable until a confirmed cycle start has been logged.',disabled:!currentCount},{id:'range',label:'Choose dates or months',detail:'A date range, a month, or records through a chosen day.',disabled:!dates.length},{id:'all',label:'All cycle data',detail:dates.length?`${dates.length} recorded days · review before deleting`:'No saved cycle data to clear.',disabled:!dates.length}] as const).map(option=><Pressable key={option.id} accessibilityRole="button" accessibilityState={{selected:scope===option.id,disabled:busy||checking||!ready||option.disabled}} disabled={busy||checking||!ready||option.disabled} onPress={()=>{void choose(option.id);}} style={[g.choiceRow,scope===option.id&&g.tagSelected]}>
      <View style={{flex:1,minWidth:0}}><Text style={g.body}>{option.label}</Text><Text style={g.caption}>{option.detail}</Text></View><Text style={g.caption}>{option.disabled?'Unavailable':scope===option.id?'✓':'›'}</Text>
    </Pressable>)}
    {scope==='range'&&!confirming&&<DateSelection earliest={dates[0]} value={range} onChange={value=>{setRange(value);setConfirming(false);}}/>}
    {!checking&&scope&&valid&&<>
      <Text style={g.body}>{scope==='all'?'Every saved date, including future records':`${from} → ${through} · ${count?.calendarDays} calendar days`}</Text>
      <Text style={g.caption}>{count?.recordedDays??0} recorded days. Includes markings, check-ins, journal pages and reflections. {scope==='all'?'Cycle setup will also be reset.':'Dates outside this range stay unchanged.'}</Text>
      {!count?.recordedDays?<Text style={g.caption}>There are no saved entries in this selection. Choose another range.</Text>:confirming?<>
        <Text accessibilityRole="alert" style={g.body}>Permanently clear these records? This cannot be undone.</Text>
        <View style={g.tagRow}><ActionButton variant="danger" disabled={busy} onPress={()=>{void clear();}}>{busy?'Clearing…':'Confirm clear'}</ActionButton><ActionButton disabled={busy} onPress={()=>setConfirming(false)}>Cancel</ActionButton></View>
      </>:<ActionButton onPress={()=>setConfirming(true)}>Review selection</ActionButton>}
      {!confirming&&<ActionButton variant="quiet" onPress={()=>{setScope(null);setRange({start:null,end:null});}}>Cancel selection</ActionButton>}
    </>}
    {!!message&&<Text accessibilityLiveRegion="polite" style={g.body}>{message}</Text>}
  </View>;
}
