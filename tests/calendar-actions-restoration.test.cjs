const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(file) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>name==='./cycle'?load('utils/cycle.ts'):require(name)});
  return exports;
}
const plain=value=>JSON.parse(JSON.stringify(value));
const month=load('utils/trackedMonthSelection.ts');
const available=['2025-12','2026-02','2026-12','2027-01'];
test('month thumbnails toggle independently and range shortcuts skip months with no records',()=>{
  let selection=month.toggleTrackedMonth([],available,'2025-12');
  selection=month.toggleTrackedMonth(selection,available,'2026-12');
  assert.deepEqual(plain(selection),['2025-12','2026-12']);
  assert.deepEqual(plain(month.toggleTrackedMonth(selection,available,'2025-12')),['2026-12']);
  assert.deepEqual(plain(month.selectTrackedMonthRange(available,'2026-02','2026-12-30','through-now')),['2026-02','2026-12']);
  assert.deepEqual(plain(month.selectTrackedMonthRange(available,'2026-02','2026-12-30','earlier')),['2025-12','2026-02']);
  assert.deepEqual(plain(month.toggleTrackedMonth(selection,available,'2026-03')),['2025-12','2026-12']);
});
test('the clear-by-month section renders calendar thumbnails instead of a date wheel',()=>{
  const source=fs.readFileSync('components/ClearCycleData.tsx','utf8');
  assert.match(source,/<ScrollView horizontal/);
  assert.match(source,/tracked days/);
  assert.match(source,/scope: "months", months: selectedMonths/);
  assert.doesNotMatch(source,/DatePickerDialog|monthPickerOpen/);
});
const {calendarDayActionState:state}=load('utils/calendarDayActionState.ts');
test('long-press distinguishes manually recorded days, past and future predictions, luteal and ordinary dates',()=>{
  const day='2026-12-30', today=day;
  const empty={days:{},journal:{}};
  assert.deepEqual(plain(state(empty,day,today)),{recorded:false,estimate:false,clearAllowed:true});
  assert.deepEqual(plain(state(empty,'2026-12-29',today,'menstrual')),{recorded:false,estimate:true,clearAllowed:true});
  assert.deepEqual(plain(state(empty,'2026-12-31',today,undefined,'luteal')),{recorded:false,estimate:true,clearAllowed:false});
  assert.deepEqual(plain(state({...empty,days:{[day]:'menstrual'}},day,today,'menstrual')),{recorded:true,estimate:false,clearAllowed:true});
  assert.deepEqual(plain(state({...empty,observations:{[day]:{kind:'other',detail:'unsure'}}},day,today)),{recorded:true,estimate:false,clearAllowed:true});
  assert.deepEqual(plain(state({...empty,days:{['2026-12-31']:'ovulation'},pendingDays:{['2026-12-31']:true}},'2026-12-31',today)),{recorded:false,estimate:true,clearAllowed:false});
});

test('single-date removal preserves other dates and private journal entries; clear removes only that day’s tracking content',()=>{
  const {removeCalendarDateLogs:remove}=load('utils/calendarDayActionState.ts');
  const day='2026-12-29', other='2026-12-30';
  const data={version:1,days:{[day]:'menstrual',[other]:'ovulation'},journal:{[day]:{mood:'Happy',notes:'x',symptoms:''},[other]:{mood:'Calm',notes:'y',symptoms:''}},reflections:{[day]:{pattern:'x'},[other]:{pattern:'y'}},diary:{[day]:'private'}};
  const marker=remove(data,[day],other,false);
  assert.equal(marker.days[day],undefined);
  assert.equal(marker.days[other],'ovulation');
  assert.deepEqual(plain(marker.journal[day]),data.journal[day]);
  const cleared=remove(data,[day],other,true);
  assert.equal(cleared.journal[day],undefined);
  assert.equal(cleared.reflections[day],undefined);
  assert.equal(cleared.diary[day],'private');
  assert.deepEqual(plain(cleared.journal[other]),data.journal[other]);
  const future='2026-12-31';
  assert.throws(()=>remove(data,[future],other,true));
  const planned={...data,days:{...data.days,[future]:'ovulation'},pendingDays:{[future]:true}};
  assert.equal(remove(planned,[future],other,false,true).days[future],undefined);
});
