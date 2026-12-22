import { FieldButton } from "./FieldBox";
import { ThemedInput } from "./ThemedInput";
import { useState } from 'react';
import { View } from 'react-native';
import { CalendarGrid, MonthNavigation } from './CalendarGrid';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { useToday } from './useToday';
import { dateKey, parseDate, selectRange, type DateRange } from '@/utils/cycle';
export function DateSelection({ value, onChange, single = false, earliest, latest }: { value: DateRange; onChange: (value: DateRange) => void; single?: boolean; earliest?: string; latest?: string }) {
  const { styles: g } = useAppTheme();
  const today = useToday();
  const [month, setMonth] = useState(() => { const d=parseDate(latest ? value.start ?? latest : today); return new Date(d.getFullYear(),d.getMonth(),1); });
  const [mode, setMode] = useState<'range'|'from'|'before'|'months'>('range');
  const [year, setYear] = useState(String(parseDate(today).getFullYear()));
  const [firstMonth, setFirstMonth] = useState<number | null>(null);
  const latestSelectable = latest && latest < today ? latest : today;
  const select = (day: string) => {
    if (day > latestSelectable) return;
    onChange(single ? {start:day,end:day} : mode==='from' ? {start:day,end:today} : mode==='before' ? {start:earliest && earliest<=day?earliest:day,end:day} : selectRange(value,day));
  };
  return <View style={g.formSection}>
    {!single && <View style={g.tagRow}>{([{id:'range',label:'Date range'},{id:'from',label:'Date → today'},{id:'before',label:'Through a date'},{id:'months',label:'Months'}] as const).map(option=><FieldButton key={option.id} accessibilityRole="button" accessibilityState={{selected:mode===option.id}} onPress={()=>{setMode(option.id);setFirstMonth(null);onChange({start:null,end:null});}} style={g.fieldOption}><Text style={g.tagText}>{option.label}{mode === option.id ? " ✓" : ""}</Text></FieldButton>)}</View>}
    {mode==='months' && !single ? <>
      <Text style={g.caption}>Choose a month, then an ending month to include every month in between.</Text>
      <ThemedInput accessibilityLabel="Range year" keyboardType="number-pad" maxLength={4} value={year} onChangeText={text=>{setYear(text);setFirstMonth(null);onChange({start:null,end:null});}}/>
      <View style={g.tagRow}>{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((label,index)=>{
        const valid=/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2200;
        const start=valid?dateKey(new Date(Number(year),index,1)):'';
        const selected=!!start&&!!value.start&&start.slice(0,7)>=value.start.slice(0,7)&&start.slice(0,7)<=(value.end??value.start).slice(0,7);
        return <FieldButton key={label} accessibilityRole="button" accessibilityState={{selected,disabled:!valid||start>today}} disabled={!valid||start>today} onPress={()=>{
          const first=firstMonth==null?index:Math.min(firstMonth,index),last=firstMonth==null?index:Math.max(firstMonth,index);
          const end=dateKey(new Date(Number(year),last+1,0));
          onChange({start:dateKey(new Date(Number(year),first,1)),end:end>today?today:end});setFirstMonth(firstMonth==null?index:null);
        }} style={[g.fieldOption,(!valid||start>today)&&g.disabled]}><Text style={g.tagText}>{label}{selected ? " ✓" : ""}</Text></FieldButton>;
      })}</View>
    </> : <>
      <Text style={g.caption}>{single?'Choose a starting point.':mode==='from'?'Choose the first day. The range ends today.':mode==='before'?'Choose the last day. The range begins with your earliest saved record.':'Tap a first and last day. One day can also be selected.'}</Text>
      <MonthNavigation datePicker month={month} onChange={setMonth}/>
      <CalendarGrid datePicker month={month} today={today} days={{}} phaseDays={{}} range={value} maxSelectableDate={latestSelectable} onSelect={select}/>
    </>}
    {value.start&&<Text style={g.body}>{value.start}{value.end&&value.end!==value.start?` → ${value.end}`:''}</Text>}
  </View>;
}
