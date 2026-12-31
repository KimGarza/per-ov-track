const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { randomUUID, randomBytes } = require("node:crypto");

// Execute the real Expo Web AES implementation against Node's Web Crypto.
function browserJournal(nativeStore, nativePlatform = "ios") {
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
      if (name.startsWith("@noble/")) return require(name);
      if (name === "expo") return { NativeModule: class {}, registerWebModule: C => new C() };
      if (name === "expo-modules-core") return { CodedError: Error };
      if (name === "react-native") return { Platform: { OS: nativeStore ? nativePlatform : "web" } };
      if (name === "expo-secure-store") return nativeStore ?? {
        setItemAsync() { throw Error("The web journal must not persist the key."); },
      };
      if (name === "expo-crypto") return {
        ...load(path.join(expo, "index.ts")),
        randomUUID,
        getRandomBytesAsync: async n => Uint8Array.from(randomBytes(n)),
      };
      if (name === "@sonnetstationsolutions/expo-argon2") return {
        Argon2Type: { Argon2id: 2 }, ARGON2_VERSION_13: 0x13,
        async hashRaw(params) {
          assert.equal(params.memory, 65536);
          assert.equal(params.iterations, 3);
          assert.equal(params.parallelism, 4);
          assert.equal(params.hashLength, 32);
          assert.equal(params.version, 0x13);
          assert.equal(params.type, 2);
          // Reference implementation stands in for the native bridge in Node CI.
          const { argon2id } = require("@noble/hashes/argon2.js");
          return argon2id(params.password, params.salt, { m: params.memory,
            t: params.iterations, p: params.parallelism, dkLen: params.hashLength, version: params.version });
        },
      };
      const extension = name === "./ExpoCryptoAES" ? ".web.ts" :
        name === "./journalPasswordKdf" && nativeStore ? ".native.ts" : ".ts";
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

test("device vault works across clients, survives recovery, and binds credentials to the owner", async () => {
  const first = browserJournal();
  const second = browserJournal();
  const { validDeviceVault } = await import("../server/api/journal-device-vault.mjs");
  const account = "owner";
  const secret = "a long private journal passphrase";
  const backup = await first.newRecovery();
  const { vault, key } = await first.makeDeviceVault(account, secret, backup);
  assert.ok(validDeviceVault(vault));
  const stored = JSON.stringify(vault);
  for (const value of [secret, first.normalizeRecoveryCode(backup), await key.key.encoded("hex")])
    assert.equal(stored.includes(value), false);
  const name = "journal:2026-12-19:1";
  const page = await first.sealJournal(account, key, name, { entry: "Before recovery" });
  const restored = await second.unlockDevice(account, vault, secret);
  assert.deepEqual(await second.openJournal(account, restored, name, page), { entry: "Before recovery" });
  await assert.rejects(second.unlockDevice(account, vault, "incorrect password"));
  await assert.rejects(second.unlockDevice("other", vault, secret));
  await assert.rejects(second.unlockDevice("other", vault, backup, true));
  const recovered = await second.unlockDevice(account, vault, backup, true);
  const replacement = await second.newRecovery();
  const changed = await second.makeDeviceVault(account, "replacement passphrase", replacement, recovered);
  assert.ok(validDeviceVault(changed.vault, vault));
  await assert.rejects(first.unlockDevice(account, changed.vault, backup, true));
  await assert.rejects(first.unlockDevice(account, changed.vault, secret));
  const reopened = await first.unlockDevice(account, changed.vault, replacement, true);
  assert.deepEqual(await first.openJournal(account, reopened, name, page), { entry: "Before recovery" });
});

test("legacy pages and offline drafts remain readable after a device key replaces the service key", async () => {
  const client = browserJournal();
  const { accountJournalKeyService } = await import("../server/api/journal-account-key.mjs");
  const legacy = accountJournalKeyService("fixture").create("a");
  const previous = await client.importAccountJournalKey(legacy.vault, legacy.key);
  const draft = await client.sealJournal("a", previous, "diary:date", "offline");
  const code = await client.newRecovery();
  const { vault } = await client.makeDeviceVault("a", "test long password", code, undefined, previous);
  const next = await client.unlockDevice("a", vault, code, true);
  assert.notEqual(next.id, previous.id);
  assert.equal(await client.openJournal("a", next, "diary:date", draft), "offline");
});

test("native keys require matching owner, login and key ID and sign-out wins delayed writes", async () => {
  const data = new Map();
  const native = browserJournal({
    setItemAsync: async (name, value) => {
      await new Promise(resolve => setTimeout(resolve, 5));
      data.set(name, value);
    },
    getItemAsync: async name => data.get(name),
    deleteItemAsync: async name => data.delete(name),
  });
  const id = randomUUID();
  const key = await native.importAccountJournalKey({ scheme: "account-v1", keyId: id }, randomBytes(32).toString("hex"));
  const vault = { scheme: "device-v2", keyId: id };
  await native.rememberJournalKey("one", key, "session1");
  assert.equal((await native.knownJournalKey("one", vault, "session1")).id, id);
  assert.equal(await native.knownJournalKey("one", vault, "session2"), null);
  assert.equal(await native.knownJournalKey("two", vault, "session1"), null);
  assert.equal(await native.knownJournalKey("one", { ...vault, keyId: randomUUID() }, "session1"), null);
  await Promise.all([native.rememberJournalKey("one", key, "session1"), native.forgetJournalKey("one")]);
  assert.equal(data.size, 0);
});

test("web journal keeps only a matching in-memory login key and forgets it at lock/sign-out", async () => {
  const web = browserJournal();
  const id = randomUUID();
  const key = await web.importAccountJournalKey({ scheme: "account-v1", keyId: id }, randomBytes(32).toString("hex"));
  const vault = { scheme: "device-v2", keyId: id };
  await web.rememberJournalKey("one", key, "login-a");
  assert.equal((await web.knownJournalKey("one", vault, "login-a")).id, id);
  assert.equal(await web.knownJournalKey("one", vault, "login-b"), null);
  assert.equal(await web.knownJournalKey("two", vault, "login-a"), null);
  assert.equal(await web.knownJournalKey("one", { ...vault, keyId: randomUUID() }, "login-a"), null);
  assert.equal(await browserJournal().knownJournalKey("one", vault, "login-a"), null);
  await web.forgetJournalKey("one");
  assert.equal(await web.knownJournalKey("one", vault, "login-a"), null);
});

test("journal setup and unlock report the real cryptographic stages without exposing secrets", async () => {
  const client = browserJournal();
  const { createJournalTrace } = require("./journal-diagnostics-loader.cjs");
  let rows = [];
  const trace = createJournalTrace(true, next => { rows = next; });
  const password = "fixture password never logged";
  const recovery = await client.newRecovery();
  const { vault } = await client.makeDeviceVault("trace-account", password, recovery, undefined, undefined, trace);
  assert.ok(rows.some(row => row.label.includes("Argon2id") && row.state === "passed" && row.progress === 100));
  assert.ok(rows.some(row => row.label === "Verify password and recovery encryption" && row.state === "passed"));
  trace.reset();
  await assert.rejects(client.unlockDevice("trace-account", vault, "incorrect password", false, trace));
  assert.ok(rows.some(row => row.label === "Decrypt password-protected vault" && row.state === "failed"));
  assert.ok(!JSON.stringify(rows).includes(password));
  assert.ok(!JSON.stringify(rows).includes(recovery));
});


test("Android and iOS KDF adapters use the existing web vault format, credentials and account binding", async () => {
  const web = browserJournal();
  const ios = browserJournal({}, "ios");
  const android = browserJournal({}, "android");
  const account = "cross-platform-fixture";
  const password = "A long café 🔐 journal password";
  const recovery = await web.newRecovery();
  const { vault, key } = await web.makeDeviceVault(account, password, recovery);
  const name = "journal:2026-12-30:1";
  const page = await web.sealJournal(account, key, name, "cross-platform");
  for (const client of [ios, android]) {
    const unlocked = await client.unlockDevice(account, vault, password);
    assert.equal(await client.openJournal(account, unlocked, name, page), "cross-platform");
    await assert.rejects(client.unlockDevice("wrong-account", vault, password));
    const recovered = await client.unlockDevice(account, vault, recovery, true);
    assert.equal(await client.openJournal(account, recovered, name, page), "cross-platform");
  }
  const nativeRecovery = await android.newRecovery();
  const nativeVault = await android.makeDeviceVault(account, password, nativeRecovery);
  const webKey = await web.unlockDevice(account, nativeVault.vault, password);
  assert.equal(await webKey.key.encoded("hex"), await nativeVault.key.key.encoded("hex"));
});
