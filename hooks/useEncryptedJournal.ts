import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Platform, Share } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { equal } from "@/server/api/sync-rules.mjs";
import { randomUUID } from "expo-crypto";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSync, visible } from "@/src/providers/SyncProvider";
import { refreshSession } from "@/src/services/auth";
import { apiPost, getApiBaseUrl } from "@/src/services/api";
import { discardDraft, load, saveDraft, synchronize, upgradeJournalStorage, type DraftCommit, type Store, type Value } from "@/src/services/sync/engine";
import { knownJournalKey, openJournal, prepareJournal, recoverJournalKey, rememberJournalKey, sealJournal,
  type JournalKey, type JournalVault, type SealedJournal } from "@/src/services/journalCrypto";
import { migrateJournal } from "@/src/services/journalMigration";
import { journalData, pageKey, pagesIn, updateContentsFormat } from "@/src/services/journalRecords";
import { emptyCycleData, type DiaryPage, type DiaryFormatting } from "@/utils/cycle";
import type { JournalRecord } from "@/utils/journalFormatting";
import type { DraftStorage } from "./useRecordDraft";

type SavedPage = SealedJournal & { number?: number; modifiedAt?: string };
const isSealed = (value: unknown): value is SavedPage =>
  !!value && typeof value === "object" && "sealed" in value && typeof value.sealed === "string";
const same = equal;
const journalPage = (name: string) => /^journal:\d{4}-\d{2}-\d{2}:\d+$/.test(name);
const migrationMarker = (account: string) => `crimson.journal-migrated.${account}`;
const hasLegacy = (value: Value) => !!value && ("diary" in value || "diaryStyle" in value);
const withoutLegacy = (value: Value): Value => {
  if (!value) return null;
  const next = { ...value };
  delete next.diary;
  delete next.diaryStyle;
  return next;
};

async function protectOldDeviceData(account: string, key: JournalKey) {
  await upgradeJournalStorage(account, async state => {
    const drafts = state.drafts ??= {};
    for (const [name, draft] of Object.entries(drafts)) {
      if (!name.startsWith("diary:") || isSealed(draft.value)) continue;
      drafts[name] = {
        ...draft,
        value: await sealJournal(account, key, name, draft.value),
        base: await sealJournal(account, key, name + ":base", draft.base),
      };
    }
    const preserve = async (day: string, version: unknown) => {
      const name = `journal-device-history:${day}:${randomUUID()}`;
      drafts[name] = { value: await sealJournal(account, key, name, version), base: null };
    };
    for (const [name, versions] of Object.entries(state.recovery ?? {})) {
      if (!name.startsWith("day:")) continue;
      for (const version of versions) {
        if (!hasLegacy(version.operation.value) && !hasLegacy(version.operation.base) && !hasLegacy(version.remote.value)) continue;
        await preserve(name.slice(4), version);
        version.operation.value = withoutLegacy(version.operation.value);
        version.operation.base = withoutLegacy(version.operation.base);
        version.remote.value = withoutLegacy(version.remote.value);
      }
    }
    for (const [name, version] of Object.entries(state.conflicts)) {
      if (!name.startsWith("day:") || (!hasLegacy(version.operation.value) && !hasLegacy(version.operation.base) &&
        !hasLegacy(version.remote.value))) continue;
      await preserve(name.slice(4), version);
      version.operation.value = withoutLegacy(version.operation.value);
      version.operation.base = withoutLegacy(version.operation.base);
      version.remote.value = withoutLegacy(version.remote.value);
    }
    for (const operation of state.pending) {
      if (!operation.key.startsWith("day:") || (!hasLegacy(operation.value) && !hasLegacy(operation.base))) continue;
      await preserve(operation.key.slice(4), operation);
      operation.value = withoutLegacy(operation.value);
      operation.base = withoutLegacy(operation.base);
      operation.id = randomUUID();
      operation.batchId = undefined;
      operation.sent = false;
      if (operation.blocked === "legacy-journal") delete operation.blocked;
    }
  });
}

export function useEncryptedJournal(account: string) {
  const { session } = useAuth();
  const { store, write, resolve } = useSync();
  const persisted = store?.documents["journal-vault"]?.value as JournalVault | undefined;
  const [registered, setRegistered] = useState<JournalVault>();
  const candidate = persisted ?? registered;
  const vaultId = candidate?.keyId;
  const wrapped = candidate?.wrapped;
  const vault = useMemo<JournalVault | undefined>(
    () => vaultId && wrapped ? { version: 1, keyId: vaultId, wrapped } : undefined,
    [vaultId, wrapped],
  );
  const [key, setKey] = useState<JournalKey>();
  const preparedLocal = useRef<string | undefined>(undefined);
  const [localKeyChecked, setLocalKeyChecked] = useState(false);
  const [ready, setReady] = useState(false);
  const [migrationError, setMigrationError] = useState(false);
  const [snapshot, setSnapshot] = useState<{
    keyId: string;
    data: ReturnType<typeof journalData>;
    drafts: Record<string, { value: JournalRecord; base: JournalRecord; generation?: number }>;
    unreadable: boolean;
  }>();
  const cache = useRef(new Map<string, { sealed: string; value: Promise<DiaryPage> }>());
  const draftLane = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!vault) return;
    void knownJournalKey(account, vault).then(stored => {
      if (active && stored) setKey(previous => previous ?? stored);
    }).catch(() => {}).finally(() => {
      if (active) setLocalKeyChecked(true);
    });
    return () => { active = false; };
  }, [account, vault]);

  const access = async () => {
    const base = getApiBaseUrl();
    const current = session && await refreshSession(session);
    if (!base || !current || !mounted.current) throw new Error("Connect and sign in again to continue.");
    return { base, token: current.idToken };
  };

  const finishMigration = async (unlocked: JournalKey) => {
    setMigrationError(false);
    try {
      await protectOldDeviceData(account, unlocked);
      const marker = migrationMarker(account);
      if ((await AsyncStorage.getItem(marker).catch(() => null)) !== unlocked.id) {
        const { base, token } = await access();
        // Use the same worker as the rest of the app to drain writes before and after migration.
        await synchronize(account, base, token, () => mounted.current);
        await migrateJournal(token, account, unlocked, () => mounted.current);
        const migrated = await synchronize(account, base, token, () => mounted.current);
        if (Object.values(migrated.documents).some(document => hasLegacy(document.value))) {
          throw new Error("Saved pages still need to finish syncing.");
        }
        await AsyncStorage.setItem(marker, unlocked.id).catch(() => {});
      }
      if (mounted.current) setReady(true);
    } catch {
      if (mounted.current) setMigrationError(true);
    }
  };

  const activate = async (generated: Awaited<ReturnType<typeof prepareJournal>>) => {
    const { token, base } = await access();
    const current = await synchronize(account, base, token, () => mounted.current);
    if (current.documents["journal-vault"]?.value) throw new Error("A journal was already set up. Reopen it to unlock.");
    if (current.pending.some(operation => operation.key.startsWith("day:") &&
      (hasLegacy(operation.value) || hasLegacy(operation.base))) || !mounted.current) {
      throw new Error("Finish syncing saved edits before setting up encryption.");
    }
    await apiPost("/sync", {
      id: generated.vault.keyId, version: 1, key: "journal-vault", base: null, baseRevision: 0,
      value: generated.vault, generation: current.generation,
    }, { token });
    if (!mounted.current) return;
    setRegistered(generated.vault);
    setKey(generated.key);
    await rememberJournalKey(account, generated.key).catch(() => {});
    await finishMigration(generated.key);
  };

  const unlock = async (code: string) => {
    if (!vault) return;
    const recovered = await recoverJournalKey(account, vault, code);
    if (!mounted.current) return;
    preparedLocal.current = recovered.id;
    setKey(recovered);
    await rememberJournalKey(account, recovered).catch(() => {});
    await finishMigration(recovered);
  };

  const resumeRememberedKey = useEffectEvent((remembered: JournalKey) => finishMigration(remembered));
  useEffect(() => {
    if (!key || !localKeyChecked || preparedLocal.current === key.id || ready || registered) return;
    preparedLocal.current = key.id;
    void Promise.resolve().then(() => resumeRememberedKey(key));
  }, [key, localKeyChecked, ready, registered]);

  useEffect(() => {
    if (!key || !ready || !store) return;
    let active = true;
    const keys = new Set([...Object.keys(store.documents), ...store.pending.map(p => p.key), ...Object.keys(store.conflicts)].filter(journalPage));
    const known = cache.current;
    for (const cached of known.keys()) if (!keys.has(cached)) known.delete(cached);
    void (async () => {
      let unreadable = false;
      const pages: [string, DiaryPage, { number?: number; modifiedAt?: string }][] = [];
      const names = [...keys];
      for (let index = 0; index < names.length && active; index += 32) {
        const batch = await Promise.all(names.slice(index, index + 32).map(async name => {
          const envelope = visible(store, name);
          if (!isSealed(envelope)) return;
          if (known.get(name)?.sealed !== envelope.sealed) {
            known.set(name, { sealed: envelope.sealed, value: openJournal<DiaryPage>(account, key, name, envelope) });
          }
          try {
            const page = await known.get(name)!.value;
            const previous = store.documents[name]?.value as SavedPage | null | undefined;
            return [name, page, {
              number: envelope.number ?? previous?.number,
              modifiedAt: envelope.modifiedAt ?? previous?.modifiedAt,
            }] as typeof pages[number];
          } catch { unreadable = true; }
        }));
        pages.push(...batch.filter(page => page !== undefined));
      }
      if (!active) return;
      const drafts: NonNullable<typeof snapshot>["drafts"] = {};
      await Promise.all(Object.entries(store.drafts ?? {}).map(async ([name, draft]) => {
        if (!name.startsWith("diary:") || !isSealed(draft.value) || !isSealed(draft.base)) return;
        try {
          drafts[name] = {
            value: await openJournal<JournalRecord>(account, key, name, draft.value),
            base: await openJournal<JournalRecord>(account, key, name + ":base", draft.base),
            generation: draft.generation,
          };
        } catch { unreadable = true; }
      }));
      if (active) setSnapshot({
        keyId: key.id, drafts, unreadable, data: journalData(pages),
      });
    })();
    return () => { active = false; };
  }, [account, key, ready, store]);

  const storage = useMemo(() => ({
    mergeRemote: false,
    save(name: string, value: JournalRecord, base: JournalRecord, generation: number | undefined) {
      if (!key) return Promise.reject(new Error("Journal is locked."));
      const saving = draftLane.current.then(async () => {
        const [encrypted, encryptedBase] = await Promise.all([
          sealJournal(account, key, name, value),
          sealJournal(account, key, name + ":base", base),
        ]);
        // A close never turns a previously queued draft into readable local data.
        await saveDraft(account, name, encrypted, encryptedBase, generation);
      });
      draftLane.current = saving.catch(() => {});
      return saving;
    },
    async discard(name: string) {
      await draftLane.current;
      await discardDraft(account, name);
    },
  }) satisfies Omit<DraftStorage<JournalRecord>, "cached">, [account, key]);

  const savedPage = (state: Store, unlocked: JournalKey, name: string) => {
    const current = visible(state, name);
    return isSealed(current) ? openJournal<DiaryPage>(account, unlocked, name, current) : Promise.resolve(undefined);
  };

  const save = async (day: string, value: JournalRecord, base: JournalRecord, guard: DraftCommit) => {
    if (!key || snapshot?.unreadable) throw new Error("Journal is locked.");
    await draftLane.current;
    const next = pagesIn(value);
    const before = pagesIn(base);
    const transaction: DraftCommit = { generation: guard.generation };
    await write(async state => {
      const changes: Record<string, Value> = {};
      for (const part of new Set([...Object.keys(next), ...Object.keys(before)])) {
        const slot = Number(part);
        const name = pageKey(day, slot);
        if (same(before[slot], next[slot])) continue;
        if (!same(before[slot], await savedPage(state, key, name))) {
          throw new Error("This journal page changed on another device. Review the saved version before editing it again.");
        }
        changes[name] = next[slot] ? await sealJournal(account, key, name, next[slot]) : null;
      }
      const draftName = "diary:" + day;
      const stored = state.drafts?.[draftName]?.value;
      if (isSealed(stored) && same(await openJournal(account, key, draftName, stored), value))
        transaction.draft = { key: draftName, value: stored };
      return changes;
    }, transaction);
  };

  const styleContents = async (day: string, slot: number, change: Partial<DiaryFormatting>) => {
    if (!key || snapshot?.unreadable) return;
    const name = pageKey(day, slot);
    await write(async state => {
      const page = await savedPage(state, key, name);
      return page ? { [name]: await sealJournal(account, key, name, updateContentsFormat(page, change)) } : {};
    });
  };

  const exportEntries = async () => {
    if (!key || snapshot?.unreadable) throw new Error("Unlock all pages before exporting.");
    const state = await load(account);
    const names = new Set([...Object.keys(state.documents), ...state.pending.map(op => op.key),
      ...Object.keys(state.conflicts)].filter(name => journalPage(name) || name.startsWith("journal-history:")));
    const pages = await Promise.all([...names].sort().map(async name => {
      const value = visible(state, name);
      const alternate = state.conflicts[name]?.remote.value;
      return isSealed(value) || isSealed(alternate) ? {
        page: name,
        number: isSealed(value) ? value.number : undefined,
        content: isSealed(value) ? await openJournal(account, key, name, value) : null,
        ...(name in state.conflicts && {
          alternate: isSealed(alternate) ? await openJournal(account, key, name, alternate) : null,
        }),
      } : undefined;
    }));
    const drafts = await Promise.all(Object.entries(state.drafts ?? {}).map(async ([name, draft]) =>
      (name.startsWith("diary:") || name.startsWith("journal-device-history:")) && isSealed(draft.value)
        ? { page: name, content: await openJournal(account, key, name, draft.value) } : undefined));
    const text = JSON.stringify({ pages: pages.filter(Boolean), drafts: drafts.filter(Boolean) }, null, 2);
    if (!mounted.current) return;
    if (Platform.OS === "web") {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "crimson-rhythm-journal.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else await Share.share({ message: text, title: "Crimson Rhythm Journal" });
  };

  return {
    loaded: !!store, vault, key, localKeyChecked, ready: ready && snapshot?.keyId === key?.id,
    migrationError, activate, unlock, retryMigration: () => key && finishMigration(key),
    data: snapshot?.data ?? emptyCycleData(), draft: (day: string) => ({ ...storage, cached: snapshot?.drafts["diary:" + day] }),
    conflicts: Object.values(store?.conflicts ?? {}).filter(conflict => journalPage(conflict.operation.key)),
    readConflict: async (name: string, value: Value) => key && isSealed(value) ? openJournal<DiaryPage>(account, key, name, value) : null,
    resolve, save, styleContents, exportEntries, unreadable: snapshot?.unreadable === true,
  };
}
