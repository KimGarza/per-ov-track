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
  require: name => name.includes('sync-rules') ? require('../server/api/sync-rules.mjs') : name.includes('async-storage') ? { default: {} } : { emptyCycleData: () => ({ version: 1, days: {}, journal: {} }) },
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

test('an extra journal page survives sync and a cycle-only clear even when page one is blank', async () => {
  const { validateDocument } = await import('../server/api/unified-sync.mjs');
  const { journalLimits, journalOnly } = await import('../server/api/sync-rules.mjs');
  const date = '2026-11-02';
  const empty = { version: 1, days: {}, journal: {} };
  const diaryStyle = {
    font: 'theme', ink: 'text', highlight: 'none',
    pages: { 2: { title: 'Reflection', entry: 'Saved on page two' } },
  };
  const local = { ...empty, days: { [date]: 'menstrual' }, diaryStyles: { [date]: diaryStyle } };
  const document = entryForDay(local, date);
  assert.equal(validateDocument('day:' + date, document), true);
  const journal = journalOnly(document);
  assert.deepEqual(journal, { diaryStyle });
  const restored = applyRemote(empty, { ...journal, date });
  assert.equal(entryForDay(restored, date).deleted, undefined);
  assert.deepEqual(restored.diaryStyles[date].pages, diaryStyle.pages);
  assert.equal(validateDocument('day:' + date, {
    diaryStyle: { ...diaryStyle, pages: { 2: { title: '', entry: 'x'.repeat(journalLimits.pageLength + 1) } } },
  }), false);
});

test('page-specific typography and formatting-only journal edits survive sync and cycle clearing', async () => {
  const { validateDocument } = await import('../server/api/unified-sync.mjs');
  const { journalOnly } = await import('../server/api/sync-rules.mjs');
  const date = '2026-11-02';
  const empty = { version: 1, days: {}, journal: {} };
  const diaryStyle = {
    font: 'Kalam', ink: 'text', highlight: 'none',
    pages: { 2: { title: '', entry: '', style: { font: 'DancingScript', ink: 'rose', highlight: 'sage' } } },
  };
  const document = entryForDay({ ...empty, diaryStyles: { [date]: diaryStyle } }, date);
  assert.equal(document.deleted, undefined);
  assert.equal(validateDocument('day:' + date, document), true);
  assert.deepEqual(journalOnly(document), { diaryStyle });
  assert.deepEqual(applyRemote(empty, { ...journalOnly(document), date }).diaryStyles[date], diaryStyle);
  const malformed = { ...diaryStyle, pages: { 2: { title: '', entry: '', style: { font: 'unknown' } } } };
  assert.equal(validateDocument('day:' + date, { diaryStyle: malformed }), false);
});

test('journal date stamps and selected fonts sync with bounds tied to their own text', async () => {
  const { validateDocument } = await import('../server/api/unified-sync.mjs');
  const { journalOnly } = await import('../server/api/sync-rules.mjs');
  const date = '2026-11-02';
  const key = 'day:' + date;
  const style = { font: 'theme', ink: 'text', highlight: 'none' };
  const marks = [{ start: 0, end: 3, font: 'DancingScript' }];
  const diaryStyle = { ...style, dated: true, entryFonts: marks,
    pages: { 2: { title: 'abc', entry: '', titleFonts: marks } } };
  const doc = { date, diary: 'abc def', diaryStyle };
  assert.equal(validateDocument(key, doc), true);
  assert.deepEqual(journalOnly(doc), { diary: doc.diary, diaryStyle });
  assert.deepEqual(journalOnly({ diaryStyle: { ...style, dated: true } }), { diaryStyle: { ...style, dated: true } });
  assert.equal(validateDocument(key, { ...doc, diary: 'ab' }), false);
  assert.equal(validateDocument(key, { ...doc, diaryStyle: { ...diaryStyle, entryFonts: [...marks, ...marks] } }), false);
  assert.equal(validateDocument(key, { ...doc, diaryStyle: { ...diaryStyle, dated: 'tomorrow' } }), false);

  const source = fs.readFileSync(path.join(__dirname, '../utils/journalFormatting.ts'), 'utf8');
  const fonts = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: fonts });
  const first = fonts.applyJournalFont([], 1, 4, 'Kalam');
  const second = fonts.applyJournalFont(first, 2, 3, 'DancingScript');
  assert.deepEqual(JSON.parse(JSON.stringify(second)), [
    { start: 1, end: 2, font: 'Kalam' }, { start: 2, end: 3, font: 'DancingScript' }, { start: 3, end: 4, font: 'Kalam' },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(fonts.adjustJournalFonts(second, 'abcde', 'Xabcde'))),
    JSON.parse(JSON.stringify(second)).map(run => ({ ...run, start: run.start + 1, end: run.end + 1 })));

  const mixed = JSON.parse(JSON.stringify(fonts.styleJournalRange(second, 2, 4, { ink: 'rose', highlight: 'sage' })));
  assert.deepEqual(mixed, [
    { start: 1, end: 2, font: 'Kalam' },
    { start: 2, end: 3, font: 'DancingScript', ink: 'rose', highlight: 'sage' },
    { start: 3, end: 4, font: 'Kalam', ink: 'rose', highlight: 'sage' },
  ]);
  assert.equal(validateDocument(key, { ...doc, diaryStyle: { ...diaryStyle, entryFonts: mixed } }), true);
  assert.equal(validateDocument(key, { ...doc, diaryStyle: { ...diaryStyle, entryFonts: [
    { start: 0, end: 1, ink: '#fff' },
  ] } }), false);
  const edit = fonts.changedJournalRange('aaa', 'aaaa', { start: 1, end: 1 });
  const shifted = fonts.adjustJournalFonts([{ start: 0, end: 3, highlight: 'sage' }], 'aaa', 'aaaa', edit);
  const changed = fonts.styleJournalRange(shifted, edit.start, edit.newEnd, { highlight: 'none' });
  assert.deepEqual(JSON.parse(JSON.stringify(changed)), [
    { start: 0, end: 1, highlight: 'sage' },
    { start: 1, end: 2, highlight: 'none' },
    { start: 2, end: 4, highlight: 'sage' },
  ]);
});

test('concurrent page-one text and font edits retain a matching text and format pair', async () => {
  const { mergeDocument } = await import('../server/api/sync-rules.mjs');
  const key = 'day:2026-11-02';
  const diaryStyle = { font: 'theme', ink: 'text', highlight: 'none' };
  const base = { diary: 'abcd', diaryStyle };
  const marked = { ...base, diaryStyle: { ...diaryStyle, entryFonts: [{ start: 0, end: 2, font: 'Kalam' }] } };
  const reworded = { ...base, diary: 'ZZabcd', notes: 'Keep this unrelated note' };
  assert.equal(mergeDocument(base, marked, reworded, key).conflict, true);
  const result = mergeDocument(base, marked, reworded, key, true);
  assert.equal(result.archived, true);
  assert.deepEqual(result.value, { ...marked, notes: reworded.notes });
  assert.deepEqual(mergeDocument(base, reworded, marked, key, true).value, reworded);
});
