const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
function fixture() {
  const records = new Map();
  let failSave = false;
  const storage = {
    readStore: async (a) => records.get(a) ?? null,
    writeStore: async (a, v) => {
      if (failSave) throw Error('disk full');
      records.set(a, v);
    },
    deleteStore: async (a) => records.delete(a),
    storageLock: async (a, f) => f(),
  };
  const exports = {};
  let handler = async () => {
    throw Error('offline');
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync('src/services/sync/engine.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      require: (n) =>
        n === 'expo-crypto'
          ? { randomUUID }
          : n === './storage'
            ? storage
            : { developmentBrowserHeaders: () => ({}) },
      fetch: (...args) => handler(...args),
      setTimeout,
      clearTimeout,
      AbortController,
      console,
      Date,
      Map,
      Set,
      JSON,
      Promise,
    },
  );
  return {
    engine: exports,
    records,
    setFail: (v) => (failSave = v),
    setHandler: (f) => (handler = f),
  };
}
test('atomic local edit survives restart, disk failure retains original snapshot, and accounts are isolated', async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit('one', { theme: { name: 'petal' } });
  const s = await e.load('one');
  assert.equal(s.pending.length, 1);
  assert.equal(e.visible(s, 'theme').name, 'petal');
  assert.equal((await e.load('other')).pending.length, 0);
  f.setFail(true);
  await assert.rejects(
    e.edit('one', { theme: { name: 'grace' } }),
    /disk full/,
  );
  f.setFail(false);
  assert.equal(e.visible(await e.load('one'), 'theme').name, 'petal');
  await e.edit('one', { 'day:2026-11-01': null });
  assert.equal(e.visible(await e.load('one'), 'day:2026-11-01'), null);
});
test('failed upload preserves queue; upload receipt never skips a remote download', async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit('one', { theme: { name: 'petal' } });
  let gets = 0,
    posts = 0;
  f.setHandler(async (url, options) => {
    if (options.method === 'POST') {
      posts++;
      if (posts === 1) throw Error('lost response');
      return {
        ok: true,
        status: 200,
        json: async () => ({ value: { name: 'petal' }, revision: 10 }),
      };
    }
    gets++;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        generation: 0,
        resets: [],
        boundary: gets > 2 ? 11 : 5,
        cursor: gets > 2 ? 11 : 5,
        more: false,
        changes:
          gets > 2
            ? [{ key: 'avatar', value: { id: 'dove' }, revision: 11 }]
            : [],
      }),
    };
  });
  await assert.rejects(e.synchronize('one', 'https://test', 'token'));
  assert.equal((await e.load('one')).pending.length, 1);
  await e.synchronize('one', 'https://test', 'token');
  const s = await e.load('one');
  assert.equal(s.pending.length, 0);
  assert.equal(e.visible(s, 'avatar').id, 'dove');
  assert.equal(s.cursor, 11);
});
test('conflict pauses one entity while unrelated changes sync and resolution retains the chosen content', async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit('one', { theme: { name: 'petal' }, avatar: { id: 'heart' } });
  f.setHandler(async (url, o) =>
    o.method === 'POST'
      ? JSON.parse(o.body).key === 'theme'
        ? {
            ok: false,
            status: 409,
            json: async () => ({
              error: 'ENTRY_CONFLICT',
              remote: { value: { name: 'grace' }, revision: 1 },
            }),
          }
        : {
            ok: true,
            status: 200,
            json: async () => ({ value: { id: 'heart' }, revision: 2 }),
          }
      : {
          ok: true,
          status: 200,
          json: async () => ({
            changes: [],
            resets: [],
            generation: 0,
            cursor: 0,
            boundary: 0,
            more: false,
          }),
        },
  );
  await e.synchronize('one', 'https://test', 'token');
  const s = await e.load('one');
  assert.equal(s.pending.length, 0);
  assert.ok(s.conflicts.theme);
  assert.equal(e.visible(s, 'avatar').id, 'heart');
  await e.resolveConflict('one', 'theme', 'local');
  assert.equal((await e.load('one')).pending.length, 1);
});
test('snapshot recovery preserves pending edits and current post-reset server records', async () => {
  const f = fixture(),
    e = f.engine;
  await e.edit('one', { theme: { name: 'petal' } });
  let snapped = false;
  f.setHandler(async (url, o) => {
    if (o.method === 'POST')
      return {
        ok: true,
        status: 200,
        json: async () => ({ value: { name: 'petal' }, revision: 20 }),
      };
    if (url.includes('snapshot=1')) {
      snapped = true;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          documents: [
            {
              key: 'day:2026-11-01',
              value: { kind: 'menstrual' },
              revision: 10,
            },
          ],
          boundary: 12,
          after: 'theme',
          more: false,
        }),
      };
    }
    if (!snapped)
      return {
        ok: false,
        status: 410,
        json: async () => ({ error: 'SNAPSHOT_REQUIRED' }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        changes: [],
        resets: [{ generation: 1, revision: 5, from: null, through: null }],
        generation: 1,
        boundary: 20,
        cursor: 20,
        more: false,
      }),
    };
  });
  await e.synchronize('one', 'https://test', 'token');
  const s = await e.load('one');
  assert.equal(e.visible(s, 'day:2026-11-01').kind, 'menstrual');
  assert.equal(e.visible(s, 'theme').name, 'petal');
  assert.equal(s.pending.length, 0);
  assert.equal(s.snapshot, undefined);
});
