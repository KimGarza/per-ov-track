import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytesAsync, randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export type JournalVault = { version: 1; keyId: string; wrapped: string };
export type JournalKey = { id: string; key: Awaited<ReturnType<typeof AESEncryptionKey.generate>> };
export type SealedJournal = { version: 1; keyId: string; sealed: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const context = (account: string, id: string, purpose: string, name: string) =>
  encoder.encode(JSON.stringify(["crimson-journal", 1, account, id, purpose, name]));
const storageName = (account: string) => `crimson.journal-key.${account}`;
export const normalizeRecoveryCode = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();
const hex = (data: Uint8Array) => Array.from(data, n => n.toString(16).padStart(2, "0")).join("");

export async function prepareJournal(account: string) {
  const key = { id: randomUUID(), key: await AESEncryptionKey.generate() };
  const code = hex(await getRandomBytesAsync(32));
  const recovery = await AESEncryptionKey.import(code, "hex");
  const wrapped = await aesEncryptAsync(await key.key.bytes(), recovery, {
    additionalData: context(account, key.id, "recovery", "vault"),
  });
  const vault: JournalVault = { version: 1, keyId: key.id, wrapped: await wrapped.combined("base64") };
  return { code: code.match(/.{8}/g)!.join("-"), key, vault };
}

export async function rememberJournalKey(account: string, key: JournalKey) {
  if (Platform.OS === "web") return;
  await SecureStore.setItemAsync(storageName(account), key.id + ":" + await key.key.encoded("hex"), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function knownJournalKey(account: string, vault: JournalVault): Promise<JournalKey | null> {
  if (Platform.OS === "web") return null;
  const stored = await SecureStore.getItemAsync(storageName(account));
  const [id, hexKey] = stored?.split(":") ?? [];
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
  if (value.version !== 1 || value.keyId !== key.id) throw new Error("Journal key mismatch");
  const data = await aesDecryptAsync(AESSealedData.fromCombined(value.sealed), key.key, {
    additionalData: context(account, key.id, "entry", name),
  });
  return JSON.parse(decoder.decode(data)) as T;
}
