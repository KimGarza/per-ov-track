import { deriveJournalPasswordKey } from "./journalPasswordKdf";
import { getRandomBytesAsync, randomUUID, AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { journalStep, type JournalTrace } from "./journalDiagnostics";

export type JournalVault = { version: 1; keyId: string; wrapped: string; scheme?: "account-v1" | "device-v2" };
export type DeviceVault = JournalVault & {
  scheme: "device-v2";
  passwordBox: string;
  salt: string;
  kdf: "argon2id-64m-t3-p4";
  revision: string;
  acknowledged: 1;
  acknowledgedAt: string;
  check: string;
  previousId?: string;
  previousBox?: string;
};
export type JournalKey = { previous?: JournalKey; id: string; key: Awaited<ReturnType<typeof AESEncryptionKey.generate>> };
export type SealedJournal = { version: 1; keyId: string; sealed: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const context = (account: string, id: string, purpose: string, name: string) =>
  encoder.encode(JSON.stringify(["crimson-journal", 1, account, id, purpose, name]));
const storageName = (account: string) => `crimson.journal-key.${account}`;
export const normalizeRecoveryCode = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();
export async function importAccountJournalKey(vault: JournalVault, hexKey: string): Promise<JournalKey> {
  if (vault.scheme !== "account-v1" || !/^[a-f0-9]{64}$/.test(hexKey)) throw new Error("Invalid journal key");
  return { id: vault.keyId, key: await AESEncryptionKey.import(hexKey, "hex") };
}

// Serialize save and removal so a slow keychain write cannot outlive sign-out.
let keyStorage: Promise<void> = Promise.resolve();
// Never persist a browser key: retain it only in this running authenticated session.
const webKeys = new Map<string, { key: JournalKey; login: string }>();
function serializeKeyChange(change: () => Promise<void>) {
  const next = keyStorage.then(change);
  keyStorage = next.catch(() => {});
  return next;
}

export async function rememberJournalKey(account: string, key: JournalKey, login = "") {
  if (Platform.OS === "web") {
    if (login) webKeys.set(account, { key, login });
    return;
  }
  await serializeKeyChange(async () => SecureStore.setItemAsync(storageName(account), [key.id, await key.key.encoded("hex"), login].join(":"), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }));
}

export async function knownJournalKey(account: string, vault: JournalVault, login = ""): Promise<JournalKey | null> {
  if (Platform.OS === "web") {
    const saved = webKeys.get(account);
    return login && saved?.login === login && saved.key.id === vault.keyId ? saved.key : null;
  }
  await keyStorage;
  const stored = await SecureStore.getItemAsync(storageName(account));
  const [id, hexKey, owner = ""] = stored?.split(":") ?? [];
  if (vault.scheme === "device-v2" && (!login || owner !== login)) return null;
  return id === vault.keyId && hexKey ? { id, key: await AESEncryptionKey.import(hexKey, "hex") } : null;
}

export async function recoverJournalKey(account: string, vault: JournalVault, code: string): Promise<JournalKey> {
  const digits = normalizeRecoveryCode(code);
  if (digits.length !== 64 || !/^[a-f\d]+$/.test(digits)) throw new Error("Invalid recovery code");
  const recovery = await AESEncryptionKey.import(digits, "hex");
  const raw = await aesDecryptAsync(AESSealedData.fromCombined(vault.wrapped), recovery, {
    additionalData: context(account, vault.keyId, "recovery", "vault"),
  });
  return { id: vault.keyId, key: await AESEncryptionKey.import(raw) };
}

export async function sealJournal(account: string, key: JournalKey, name: string, value: unknown): Promise<SealedJournal> {
  const data = await aesEncryptAsync(encoder.encode(JSON.stringify(value)), key.key, {
    additionalData: context(account, key.id, "entry", name),
  });
  return { version: 1, keyId: key.id, sealed: await data.combined("base64") };
}

export async function openJournal<T>(account: string, key: JournalKey, name: string, value: SealedJournal): Promise<T> {
  if (key.previous && value.keyId === key.previous.id) key = key.previous;
  if (value.version !== 1 || value.keyId !== key.id) throw new Error("Journal key mismatch");
  const data = await aesDecryptAsync(AESSealedData.fromCombined(value.sealed), key.key, {
    additionalData: context(account, key.id, "entry", name),
  });
  return JSON.parse(decoder.decode(data)) as T;
}

export async function forgetJournalKey(account: string) {
  webKeys.delete(account);
  if (Platform.OS !== "web") await serializeKeyChange(() => SecureStore.deleteItemAsync(storageName(account)));
}

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
export const newRecovery = async () => hex(await getRandomBytesAsync(32)).match(/.{1,8}/g)!.join("-");

async function passwordKey(password: string, vault: DeviceVault, trace?: JournalTrace) {
  if (vault.kdf !== "argon2id-64m-t3-p4" || !/^[a-f0-9]{32}$/.test(vault.salt)) throw Error("Invalid key settings");
  const salt = Uint8Array.from(vault.salt.match(/../g)!, pair => parseInt(pair, 16));
  const passwordBytes = encoder.encode(password);
  let bytes: Uint8Array;
  try {
    bytes = await journalStep(trace, "Derive Argon2id password key (64 MiB)", progress =>
      deriveJournalPasswordKey(passwordBytes, salt, trace?.enabled ? progress : undefined));
  } finally { passwordBytes.fill(0); }
  try { return await journalStep(trace, "Import derived AES key", () => AESEncryptionKey.import(bytes)); }
  finally { bytes.fill(0); }
}

type AESKey = JournalKey["key"];
async function wrap(account: string, id: string, purpose: string, wrapping: AESKey, target: AESKey) {
  const bytes = Uint8Array.from((await target.encoded("hex")).match(/../g)!, pair => parseInt(pair, 16));
  try {
    const sealed = await aesEncryptAsync(bytes, wrapping, { additionalData: context(account, id, purpose, "vault") });
    return await sealed.combined("base64");
  } finally { bytes.fill(0); }
}

async function unwrap(account: string, id: string, purpose: string, wrapping: AESKey, box: string) {
  const raw = await aesDecryptAsync(AESSealedData.fromCombined(box), wrapping, {
    additionalData: context(account, id, purpose, "vault"),
  });
  try { return await AESEncryptionKey.import(raw); }
  finally { raw.fill(0); }
}

export async function attachLegacy(account: string, vault: DeviceVault, current: JournalKey) {
  const verified = await aesDecryptAsync(AESSealedData.fromCombined(vault.check), current.key, {
    additionalData: context(account, current.id, "check", "vault"),
  });
  if (hex(verified) !== vault.keyId.replace(/-/g, "").repeat(2)) throw Error("Wrong device key");
  if (vault.previousId && vault.previousBox) {
    current.previous = { id: vault.previousId, key: await unwrap(account, current.id,
      "previous:" + vault.previousId, current.key, vault.previousBox) };
  }
  return current;
}

export async function unlockDevice(account: string, vault: DeviceVault, secret: string, recovery = false, trace?: JournalTrace) {
  const current = recovery ? await journalStep(trace, "Decrypt vault using recovery code", () => recoverJournalKey(account, vault, secret)) : {
    id: vault.keyId,
    key: await passwordKey(secret, vault, trace).then(protector => journalStep(trace, "Decrypt password-protected vault", () => unwrap(account, vault.keyId, "password", protector, vault.passwordBox))),
  };
  return journalStep(trace, "Verify unlocked key and any older key", () => attachLegacy(account, vault, current));
}

export const journalPasswordRequirement = "At least 4 non-space characters";
export function validJournalPassword(password: string) {
  return Array.from(password).filter(character => !/\s/u.test(character)).length >= 4;
}

export async function makeDeviceVault(account: string, password: string, recovery: string,
  current?: JournalKey, previous?: JournalKey, trace?: JournalTrace) {
  if (!validJournalPassword(password)) throw Error(journalPasswordRequirement + ".");
  const key: JournalKey = current ?? { id: randomUUID(), key: await journalStep(trace, "Generate and import journal AES key", async () => AESEncryptionKey.import(await getRandomBytesAsync(32))), previous };
  const vault: DeviceVault = {
    version: 1, scheme: "device-v2", revision: randomUUID(), keyId: key.id,
    kdf: "argon2id-64m-t3-p4", salt: hex(await journalStep(trace, "Generate encryption salt", () => getRandomBytesAsync(16))), acknowledged: 1,
    wrapped: "", passwordBox: "", acknowledgedAt: new Date().toISOString(),
    check: "",
  };
  const identifier = key.id.replace(/-/g, "").repeat(2);
  vault.check = await journalStep(trace, "Encrypt vault verification data", async () => {
    const check = await aesEncryptAsync(Uint8Array.from(identifier.match(/../g)!, pair => parseInt(pair, 16)), key.key, {
      additionalData: context(account, key.id, "check", "vault"),
    });
    return check.combined("base64");
  });
  const protector = await passwordKey(password, vault, trace);
  const backup = await journalStep(trace, "Import recovery key", () => AESEncryptionKey.import(normalizeRecoveryCode(recovery), "hex"));
  vault.passwordBox = await journalStep(trace, "Encrypt password-protected key", () => wrap(account, key.id, "password", protector, key.key));
  vault.wrapped = await journalStep(trace, "Encrypt recovery-protected key", () => wrap(account, key.id, "recovery", backup, key.key));
  if (previous) {
    vault.previousId = previous.id;
    vault.previousBox = await journalStep(trace, "Protect previous journal key", () => wrap(account, key.id, "previous:" + previous.id, key.key, previous.key));
  }
  await journalStep(trace, "Verify password and recovery encryption", async () => {
    const verified = await unwrap(account, key.id, "password", protector, vault.passwordBox);
    const restored = await recoverJournalKey(account, vault, recovery);
    const expected = await key.key.encoded("hex");
    if (await verified.encoded("hex") !== expected || await restored.key.encoded("hex") !== expected)
      throw Error("Could not verify journal setup");
  });
  return { key, vault };
}

