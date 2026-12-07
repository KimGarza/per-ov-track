const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/services/cycleSync.ts'), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exportsObject = {};
vm.runInNewContext(output, { exports: exportsObject, Object, Array, JSON, Set,
  require: name => name.includes('async-storage') ? { default: {} } : { emptyCycleData: () => ({ version: 1, days: {}, journal: {} }) },
});
const { changedDates, entryForDay, applyRemote } = exportsObject;
test('only modified dates enter the offline mutation queue', () => {
  const before = { version: 1, days: { '2026-11-01': 'menstrual' }, journal: {} };
  const after = { ...before, days: { ...before.days, '2026-11-03': 'ovulation' } };
  assert.deepEqual(Array.from(changedDates(before, after)), ['2026-11-03']);
});
test('cloud tombstone removes the full daily entry without altering other days', () => {
  const before = { version: 1, days: { '2026-11-01': 'menstrual', '2026-11-03': 'ovulation' }, journal: { '2026-11-01': { mood: 'calm', symptoms: '', notes: '' } } };
  const after = applyRemote(before, { date: '2026-11-01', deleted: true });
  assert.equal(after.days['2026-11-01'], undefined);
  assert.equal(after.journal['2026-11-01'], undefined);
  assert.equal(after.days['2026-11-03'], 'ovulation');
  assert.equal(before.days['2026-11-01'], 'menstrual');
});
test('empty daily record becomes a deletion mutation', () => {
  const entry = entryForDay({ version: 1, days: {}, journal: {} }, '2026-11-02');
  assert.equal(entry.deleted, true);
});
test('unsure observations survive sync without marking a period or ovulation', async () => {
  const { validateDocument } = await import('../server/api/unified-sync.mjs');
  const date = '2026-11-02';
  const empty = { version: 1, days: {}, journal: {} };
  const saved = applyRemote(empty, { date, otherObservation: 'sticky discharge' });
  assert.equal(saved.days[date], undefined);
  assert.equal(saved.observations[date].detail, 'sticky discharge');
  const entry = entryForDay(saved, date);
  assert.equal(entry.deleted, undefined);
  assert.equal(validateDocument('day:' + date, entry), true);
  assert.equal(validateDocument('day:' + date, { ...entry, kind: 'menstrual' }), false);
});

test('a Neither check-in saves bleeding and discharge together with no cycle marking', async () => {
  const cycleSource = fs.readFileSync(path.join(__dirname, '../utils/cycle.ts'), 'utf8');
  const cycle = {};
  vm.runInNewContext(ts.transpileModule(cycleSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: cycle, Date });
  const { validateDocument } = await import('../server/api/unified-sync.mjs');
  const date = '2026-11-02';
  const empty = { version: 1, days: {}, journal: {} };
  const symptoms = { kind: 'other', bleeding: 3, discharge: 'watery discharge' };
  const saved = cycle.applyLoggedRange(empty, null, date, date, date, symptoms);
  assert.equal(saved.days[date], undefined);
  assert.equal(cycle.readCycleData(JSON.stringify(saved)).observations[date].bleeding, 3);
  const entry = entryForDay(saved, date);
  assert.equal(entry.deleted, undefined);
  assert.equal(validateDocument('day:' + date, entry), true);
  assert.equal(validateDocument('day:' + date, { ...entry, kind: 'menstrual' }), false);
  assert.deepEqual({ ...applyRemote(empty, entry).observations[date] }, symptoms);
});
