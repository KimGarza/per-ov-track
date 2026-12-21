const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const cache={};
function load(file){
 if(cache[file])return cache[file];const exports={};cache[file]=exports;
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,Date,Object,Set,Math,require:name=>load(name.startsWith('@/')?name.slice(2)+'.ts':path.join(path.dirname(file),name)+'.ts')});return exports;
}
const {predictedCalendar}=load('utils/onboarding.ts');
const {recordedDates}=load('utils/cycleSettings.ts');
const data={version:1,days:{'2026-01-01':'menstrual','2026-01-29':'menstrual','2026-02-26':'menstrual'},journal:{'2026-01-01':{notes:'Keep me'}}};
test('obsolete prediction baselines cannot fabricate a reported start or rewrite history',()=>{
 const config={completed:true,cycleLength:30,periodLength:4,ovulationDay:16,predictionStart:'2026-12-01',useCustomLengths:true};
 assert.equal(Object.keys(data.days).length,3);
 assert.equal(data.journal['2026-01-01'].notes,'Keep me');
 const predicted=predictedCalendar(data,config,'2026-12-02',new Date(2026,11,1));
 // Actual historical menstrual observations now provide inferred anchors.
 // The obsolete baseline must still have no effect on forecasts or stored reports.
 const {predictionStart, ...withoutBaseline}=config;
 assert.deepEqual(predicted,predictedCalendar(data,withoutBaseline,'2026-12-02',new Date(2026,11,1)));
 assert.deepEqual({...predicted},{'2026-12-08':'ovulation','2026-12-23':'menstrual','2026-12-24':'menstrual','2026-12-25':'menstrual','2026-12-26':'menstrual'});
 assert.equal(data.days['2026-12-01'],undefined);
});
test('ovulation day and period length are editable; estimates can be paused and resumed',()=>{
 const config={completed:true,cycleLength:28,periodLength:2,ovulationDay:10,lastPeriodStart:'2026-12-01',useCustomLengths:true};
 const predicted=predictedCalendar(data,config,'2026-12-02',new Date(2026,11,1));
 assert.equal(predicted['2026-12-10'],'ovulation');assert.equal(predicted['2026-12-29'],'menstrual');assert.equal(predicted['2026-12-31'],undefined);
 assert.equal(Object.keys(predictedCalendar(data,{...config,predictionsEnabled:false},'2026-12-02',new Date(2026,11,1))).length,0);
 assert.equal(Object.keys(predictedCalendar(data,{...config,pregnancyIntent:'pregnant'},'2026-12-02',new Date(2026,11,1))).length,0);
 assert.equal(Object.keys(predictedCalendar(data,{...config,pregnancyIntent:'pregnant',predictionsEnabled:true},'2026-12-02',new Date(2026,11,1))).length,0);
});
test('clear choices are based on actual unique records, never inferred predictions',()=>{
 assert.equal(recordedDates({version:1,days:{},journal:{}}).length,0);
 assert.equal(recordedDates(data).length,3);
});
