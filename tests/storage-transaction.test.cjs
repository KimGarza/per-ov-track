const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const crypto = require("node:crypto"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  ts = require("typescript");
function fixture() {
  const db = new DatabaseSync(":memory:"),
    keys = new Map();
  let encryptions = 0,
    fail = false;
  const keyObject = (key) => ({
    key,
    encoded: async () => key.toString("hex"),
  });
  const AES = {
    AESEncryptionKey: {
      generate: async () => keyObject(crypto.randomBytes(32)),
      import: async (hex) => keyObject(Buffer.from(hex, "hex")),
    },
    AESSealedData: { fromCombined: (value) => Buffer.from(value, "base64") },
    aesEncryptAsync: async (bytes, key, { additionalData }) => {
      encryptions++;
      const iv = crypto.randomBytes(12),
        cipher = crypto.createCipheriv("aes-256-gcm", key.key, iv);
      cipher.setAAD(Buffer.from(additionalData));
      const data = Buffer.concat([
        iv,
        cipher.update(bytes),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
      return { combined: async () => data.toString("base64") };
    },
    aesDecryptAsync: async (bytes, key, { additionalData }) => {
      const b = Buffer.from(bytes),
        decipher = crypto.createDecipheriv(
          "aes-256-gcm",
          key.key,
          b.subarray(0, 12),
        );
      decipher.setAAD(Buffer.from(additionalData));
      decipher.setAuthTag(b.subarray(-16));
      return Buffer.concat([
        decipher.update(b.subarray(12, -16)),
        decipher.final(),
      ]);
    },
  };
  const adapter = {
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params),
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
    runAsync: async (sql, ...params) => {
      if (fail && sql.startsWith("INSERT INTO account_parts"))
        throw Error("simulated disk failure");
      return db.prepare(sql).run(...params);
    },
    withExclusiveTransactionAsync: async (work) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        await work(adapter);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const load = () => {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(
        fs.readFileSync("src/services/sync/storage.ts", "utf8"),
        { compilerOptions: { module: ts.ModuleKind.CommonJS } },
      ).outputText,
      {
        exports,
        TextEncoder,
        TextDecoder,
        Map,
        Date,
        Math,
        require: (n) =>
          n === "expo-crypto"
            ? AES
            : n === "expo-sqlite"
              ? { openDatabaseAsync: async () => adapter }
              : {
                  getItemAsync: async (k) => keys.get(k),
                  setItemAsync: async (k, v) => keys.set(k, v),
                  deleteItemAsync: async (k) => keys.delete(k),
                },
      },
    );
    return exports;
  };
  return {
    db,
    load,
    AES,
    keys,
    count: () => encryptions,
    setFail: (v) => (fail = v),
  };
}
test("native adapter commits atomically, encrypts only changed partitions, and survives a fresh process", async () => {
  const f = fixture();
  try {
    let store = f.load();
    const state = {
      version: 1,
      device: "one",
      cursor: 0,
      generation: 0,
      pending: [],
      conflicts: {},
      documents: Object.fromEntries(
        Array.from({ length: 1000 }, (_, i) => [
          "day:" + i,
          { value: { notes: "record " + i }, revision: i },
        ]),
      ),
      drafts: { "diary:2026-12-01": { value: "one", base: "" } },
    };
    await store.writeStore("one", JSON.stringify(state));
    const count = f.count();
    state.drafts["diary:2026-12-01"].value = "two";
    await store.writeStore("one", JSON.stringify(state));
    assert.equal(f.count() - count, 1);
    assert.equal(
      f.db
        .prepare("SELECT count(*) AS n FROM account_parts WHERE id='one'")
        .get().n,
      1002,
    );
    f.setFail(true);
    state.drafts["diary:2026-12-01"].value = "failed";
    await assert.rejects(
      store.writeStore("one", JSON.stringify(state)),
      /disk failure/,
    );
    f.setFail(false);
    store = f.load();
    const loaded = JSON.parse(await store.readStore("one"));
    assert.equal(loaded.drafts["diary:2026-12-01"].value, "two");
    assert.equal(Object.keys(loaded.documents).length, 1000);
    assert.equal(await store.readStore("other"), null);
    await store.deleteStore("one");
    assert.equal(await store.readStore("one"), null);
  } finally {
    f.db.close();
  }
});
