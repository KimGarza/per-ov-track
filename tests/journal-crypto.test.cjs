const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { randomUUID, randomBytes } = require("node:crypto");

// Execute the real Expo Web AES implementation against Node's Web Crypto.
function browserJournal() {
  const cache = new Map();
  const expo = path.join(process.cwd(), "node_modules/expo-crypto/src/aes");
  const load = file => {
    if (cache.has(file)) return cache.get(file);
    const module = { exports: {} };
    cache.set(file, module.exports);
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    new Function("require", "module", "exports", code)(name => {
      if (name === "expo") return { NativeModule: class {}, registerWebModule: C => new C() };
      if (name === "expo-modules-core") return { CodedError: Error };
      if (name === "react-native") return { Platform: { OS: "web" } };
      if (name === "expo-secure-store") return {
        setItemAsync() { throw Error("The web journal must not persist the key."); },
      };
      if (name === "expo-crypto") return {
        ...load(path.join(expo, "index.ts")),
        randomUUID,
        getRandomBytesAsync: async n => Uint8Array.from(randomBytes(n)),
      };
      const extension = name === "./ExpoCryptoAES" ? ".web.ts" : ".ts";
      return load(path.resolve(path.dirname(file), name + extension));
    }, module, module.exports);
    return module.exports;
  };
  return load(path.resolve("src/services/journalCrypto.ts"));
}

test("account-wrapped keys open journal pages and reject tampering or record substitution", async () => {
  const one = browserJournal();
  const two = browserJournal();
  const account = "account-one";
  const page = "journal:2026-12-17:1";
  const { accountJournalKeyService } = await import("../server/api/journal-account-key.mjs");
  const service = accountJournalKeyService("a fixture secret for the key service");
  const { key: issued, vault } = service.create(account);
  const key = await one.importAccountJournalKey(vault, issued);
  const data = { title: "Private title", entry: "Unrelated to anything on the server ✿\nAnother line" };
  const fresh = await one.sealJournal(account, key, page, data);
  const repeated = await one.sealJournal(account, key, page, data);
  assert.notEqual(fresh.sealed, repeated.sealed);
  assert.ok(!JSON.stringify(fresh).includes(data.title));
  assert.ok(!JSON.stringify(vault).includes(issued));
  await one.rememberJournalKey(account, key);
  const restored = await two.importAccountJournalKey(vault, service.open(account, vault));
  assert.deepEqual(await two.openJournal(account, restored, page, fresh), data);
  assert.throws(() => service.open("other-account", vault));
  await assert.rejects(two.importAccountJournalKey(vault, "invalid"));
  await assert.rejects(two.openJournal(account, restored, "journal:2026-12-17:2", fresh));
  await assert.rejects(two.openJournal("other-account", restored, page, fresh));
  const modified = Buffer.from(fresh.sealed, "base64");
  modified[modified.length - 1] ^= 1;
  await assert.rejects(two.openJournal(account, restored, page, { ...fresh, sealed: modified.toString("base64") }));
});
