import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { equal } from "@/server/api/sync-rules.mjs";
import { randomUUID } from "expo-crypto";
import { canUseDevShortcuts } from "@/src/services/developmentAccess";
import { createJournalTrace, type JournalDiagnosticStep } from "@/src/services/journalDiagnostics";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSync, visible } from "@/src/providers/SyncProvider";
import { refreshSession } from "@/src/services/auth";
import { rejectSession, apiPost, getApiBaseUrl } from "@/src/services/api";
import { takeFault, discardDraft, load, synchronize, upgradeJournalStorage, type DraftCommit, type Store, type Value } from "@/src/services/sync/engine";
import { attachLegacy, forgetJournalKey, makeDeviceVault, unlockDevice, type DeviceVault, importAccountJournalKey, knownJournalKey, openJournal, recoverJournalKey, rememberJournalKey, sealJournal,
  type JournalKey, type JournalVault, type SealedJournal } from "@/src/services/journalCrypto";
import { migrateJournal, resealJournal } from "@/src/services/journalMigration";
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
    async function convert(name: string, value: Value): Promise<Value> {
      if (!isSealed(value) || value.keyId === key.id) return value;
      const plain = await openJournal(account, key, name, value);
      const sealed = await sealJournal(account, key, name, plain);
      if (!same(await openJournal(account, key, name, sealed), plain)) throw Error("Draft verification failed");
      return sealed;
    }
    if (key.previous) {
      for (const [name, draft] of Object.entries(drafts)) {
        if (isSealed(draft.value)) draft.value = await convert(name, draft.value);
        if (isSealed(draft.base)) draft.base = await convert(name + ":base", draft.base);
      }
      const conflicts = [...Object.values(state.conflicts), ...Object.values(state.recovery ?? {}).flat()];
      for (const conflict of conflicts) {
        if (journalPage(conflict.operation.key))
          conflict.remote.value = await convert(conflict.operation.key, conflict.remote.value);
      }
      for (const op of [...state.pending, ...conflicts.map(conflict => conflict.operation)]) {
        if (!journalPage(op.key)) continue;
        const next = await convert(op.key, op.value);
        const base = await convert(op.key, op.base);
        if (next === op.value && base === op.base) continue;
        op.value = next;
        op.base = base;
        op.id = randomUUID();
        delete op.batchId;
        delete op.blocked;
        op.sent = false;
      }
    }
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
  const { store, write, resolve, status } = useSync();
  const [vault, setVault] = useState<DeviceVault | JournalVault | null>();
  const [panel, setPanel] = useState<"loading" | "create" | "unlock" | "legacy" | "change">("loading");
  const legacyKey = useRef<JournalKey | null>(null);
  const [key, setKey] = useState<JournalKey>();
  const [rememberFailed, setRememberFailed] = useState(false);
  const [keyError, setKeyError] = useState(false);

  const [diagnosticSteps, setDiagnosticSteps] = useState<JournalDiagnosticStep[]>([]);
  const diagnosticsEnabled = canUseDevShortcuts(true);
  const trace = useMemo(() => createJournalTrace(diagnosticsEnabled, setDiagnosticSteps), [diagnosticsEnabled]);
  const initialSnapshotLogged = useRef(false);
  const [ready, setReady] = useState(false);
  const [migrationError, setMigrationError] = useState(false);
  const [snapshot, setSnapshot] = useState<{
    keyId: string;
    data: ReturnType<typeof journalData>;
    drafts: Record<string, { value: JournalRecord; base: JournalRecord; generation?: number }>;
    unreadable: boolean;
  }>();
  const cache = useRef(new Map<string, { sealed: string; value: Promise<DiaryPage> }>());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const access = () => trace.run("Verify API configuration and refresh AWS authentication", async () => {
    const base = getApiBaseUrl();
    const current = session && await refreshSession(session);
    if (session && !current && mounted.current) rejectSession(session.idToken);
    if (!base || !current || !mounted.current) throw new Error("Connect and sign in again to continue.");
    return { base, token: current.idToken };
  });

  const finishMigration = async (unlocked: JournalKey, device: DeviceVault) => {
    setMigrationError(false);
    const migrationStep = trace.start("Prepare and synchronize journal");
    try {
      if (takeFault(account, "migration")) throw Error("Development interruption");
      await trace.run("Protect old local journal data", () => protectOldDeviceData(account, unlocked));
      const marker = migrationMarker(account);
      if ((await trace.run("Read local migration marker", () => AsyncStorage.getItem(marker)).catch(() => null)) !== unlocked.id) {
        const { base, token } = await access();
        // Use the same worker as the rest of the app to drain writes before and after migration.
        await trace.run("Synchronize pending writes", () => synchronize(account, base, token, () => mounted.current));
        await trace.run("Re-encrypt older journal pages", () => resealJournal(token, account, unlocked, device.revision, () => mounted.current));
        await trace.run("Migrate older journal data", () => migrateJournal(token, account, unlocked, () => mounted.current));
        const migrated = await trace.run("Synchronize updated vault and pages", () => synchronize(account, base, token, () => mounted.current));
        if (!mounted.current) return;
        if (migrated.documents["journal-vault"]?.value?.keyId !== unlocked.id)
          throw Error("Journal update pending");
        if (Object.values(migrated.documents).some(document => hasLegacy(document.value))) {
          throw new Error("Saved pages still need to finish syncing.");
        }
        await trace.run("Save local migration marker", () => AsyncStorage.setItem(marker, unlocked.id)).catch(() => {});
      }
      // Do not wait for the scheduled background sync to retrieve the first page index.
      const local = await trace.run("Read local page index", () => load(account));
      if (!local.lastSync) {
        try {
          const { base, token } = await access();
          await trace.run("Fetch first page index", () => synchronize(account, base, token, () => mounted.current));
        } catch { /* Offline local pages are still available. */ }
      }
      trace.pass(migrationStep);
      if (mounted.current) setReady(true);
    } catch (error) {
      trace.fail(migrationStep, error);
      if (mounted.current) setMigrationError(true);
    }
  };

  const activate = async (device: DeviceVault, unlocked: JournalKey) => {
    if (!mounted.current) return;
    setPanel("loading");
    setVault(device);
    setKey(unlocked);
    legacyKey.current = null;
    if (session?.journalLogin) {
      setRememberFailed(false);
      await trace.run("Save journal key to device secure storage", () => rememberJournalKey(account, unlocked, session.journalLogin)).catch(() => {
        if (mounted.current) setRememberFailed(true);
      });
      if (!mounted.current) return;
    }
    await finishMigration(unlocked, device);
  };

  const openWithAccount = async (manual = false) => {
    trace.reset();
    initialSnapshotLogged.current = false;
    const openStep = trace.start("Read journal setup status");
    setKeyError(false);
    setMigrationError(false);
    setPanel("loading");
    try {
      const local = await trace.run("Read encrypted local journal state", () => load(account));
      const cached = local.documents["journal-vault"]?.value as DeviceVault | undefined;
      const allowRemembered = !manual && !takeFault(account, "missing") && !!session?.journalLogin;
      let attemptedRemembered = false;
      if (allowRemembered && cached?.scheme === "device-v2") {
        const remembered = await trace.run("Read cached key from device storage", () => knownJournalKey(account, cached, session?.journalLogin)).catch(() => null);
        if (remembered) {
          attemptedRemembered = true;
          const valid = takeFault(account, "mismatch") ? null : await trace.run("Verify cached key", () => attachLegacy(account, cached, remembered)).catch(() => null);
          if (valid) { trace.pass(openStep); return await activate(cached, valid); }
        }
      }
      const { token } = await access();
      const response = await trace.run("Fetch journal vault status from AWS", () => apiPost<{ vault: DeviceVault | JournalVault | null }>("/sync", { action: "journal-status" }, { token }));
      if (!mounted.current) return;
      const existing = response.vault;
      legacyKey.current = null;
      if (!existing && cached) throw Error("Missing vault");
      setVault(existing);
      if (existing?.scheme === "device-v2") {
        if (allowRemembered && !attemptedRemembered) {
          const remembered = await trace.run("Read saved key from device storage", () => knownJournalKey(account, existing, session?.journalLogin)).catch(() => null);
          const valid = remembered && !takeFault(account, "mismatch") ? await trace.run("Verify saved key", () => attachLegacy(account, existing as DeviceVault, remembered)).catch(() => null) : null;
          if (valid) { trace.pass(openStep); return await activate(existing as DeviceVault, valid); }
        }
        setPanel("unlock");
        trace.pass(openStep);
        return;
      }
      if (existing && !existing.scheme) {
        legacyKey.current = await trace.run("Read older key from device storage", () => knownJournalKey(account, existing)).catch(() => null);
        if (!legacyKey.current) { setPanel("legacy"); trace.pass(openStep); return; }
      }
      setPanel("create");
      trace.pass(openStep);
    } catch (error) {
      trace.fail(openStep, error);
      if (mounted.current) setKeyError(true);
    }
  };
  const started = useRef(false);
  const boot = useEffectEvent(() => openWithAccount());
  useEffect(() => {
    if (!store || started.current) return;
    started.current = true;
    void Promise.resolve().then(() => boot());
  }, [store]);

  const submit = (secret: string, password: string, recovery: string, recovering: boolean) => trace.run("Submit journal credentials", async () => {
    initialSnapshotLogged.current = false;
    if (vault === undefined) throw Error("Journal status unavailable");
    if (panel === "legacy" && vault) {
      legacyKey.current = await trace.run("Recover older journal key", () => recoverJournalKey(account, vault, secret));
      setPanel("create");
      return;
    }
    const device = vault?.scheme === "device-v2" ? vault as DeviceVault : undefined;
    const current = device ? await unlockDevice(account, device, secret, recovering, trace) : undefined;
    if (current && device && !recovering && panel === "unlock") return activate(device, current);
    let previous = legacyKey.current ?? undefined;
    if (vault?.scheme === "account-v1") {
      const { token } = await access();
      const old = await trace.run("Fetch previous account-controlled key", () => apiPost<{ vault: JournalVault; key: string }>("/sync/journal-key", { migrate: true }, { token }));
      if (old.vault.keyId !== vault.keyId) throw Error("Journal changed");
      previous = await trace.run("Import previous account key", () => importAccountJournalKey(vault, old.key));
    }
    if (previous && vault && previous.id !== vault.keyId) throw Error("Journal changed");
    if (previous) {
      // Check the old key against a local page before committing the transition.
      const saved = await load(account);
      const sample = Object.entries(saved.documents).find(([name, doc]) =>
        journalPage(name) && isSealed(doc.value) && doc.value.keyId === previous?.id);
      if (sample && isSealed(sample[1].value)) await trace.run("Verify previous key against saved page", () => openJournal(account, previous!, sample[0], sample[1].value as SealedJournal));
    }
    if (vault && !current && !previous) throw Error("Older journal is locked");
    if (!mounted.current) return;
    const created = await makeDeviceVault(account, password, recovery, current, previous, trace);
    if (device) {
      created.vault.previousBox = device.previousBox;
      created.vault.previousId = device.previousId;
    }
    const { token } = await access();
    await trace.run("Save encrypted vault to AWS (journal-install)", () => apiPost("/sync", { action: "journal-install", expected: device?.revision ?? vault?.keyId ?? null,
      vault: created.vault }, { token }));
    await activate(created.vault, created.key);
  });

  const lock = async (change = false) => {
    setReady(false);
    setKey(undefined);
    setSnapshot(undefined);
    cache.current.clear();
    setPanel("loading");
    await forgetJournalKey(account).catch(() => {});
    if (change) setPanel("change");
    else await openWithAccount(true);
  };

  useEffect(() => {
    if (!key || !ready || !store) return;
    let active = true;
    const keys = new Set([...Object.keys(store.documents), ...store.pending.map(p => p.key), ...Object.keys(store.conflicts)].filter(journalPage));
    const known = cache.current;
    const reading = !initialSnapshotLogged.current ? trace.start("Decrypt saved pages and open journal") : -1;
    for (const cached of known.keys()) if (!keys.has(cached)) known.delete(cached);
    void (async () => {
      let unreadable = false;
      const pages: [string, DiaryPage, { number?: number; modifiedAt?: string }][] = [];
      const names = [...keys];
      for (let index = 0; index < names.length && active; index += 32) {
        const batch = await Promise.all(names.slice(index, index + 32).map(async name => {
          const envelope = visible(store, name);
          if (!isSealed(envelope)) return;
          if (takeFault(account, "corrupt")) {
            unreadable = true;
            return;
          }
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
      if (active) {
        if (unreadable) trace.fail(reading, new Error("Journal page could not be decrypted"));
        else trace.pass(reading);
        initialSnapshotLogged.current = true;
        setSnapshot({ keyId: key.id, drafts, unreadable, data: journalData(pages) });
      }
    })().catch(error => { if (active) { trace.fail(reading, error); setMigrationError(true); } });
    return () => { active = false; trace.cancel(reading); };
  }, [account, key, ready, store, trace]);

  const storage = useMemo(() => ({
    mergeRemote: false,
    // Unsaved journal edits exist only in the current editor. Force-closing the
    // app drops them; only an explicit checkmark creates a durable encrypted write.
    async save() {},
    async discard(name: string) {
      await discardDraft(account, name);
    },
  }) satisfies Omit<DraftStorage<JournalRecord>, "cached">, [account]);

  const savedPage = (state: Store, unlocked: JournalKey, name: string) => {
    const current = visible(state, name);
    return isSealed(current) ? openJournal<DiaryPage>(account, unlocked, name, current) : Promise.resolve(undefined);
  };

  const save = async (day: string, value: JournalRecord, base: JournalRecord, guard: DraftCommit) => {
    if (!key || snapshot?.unreadable) throw new Error("Journal is locked.");
    if (takeFault(account, "local")) throw Error("Simulated storage failure");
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
      // Previously persisted drafts remain recoverable. Clear only the exact
      // historical draft loaded by this editor, atomically with the explicit save.
      if (isSealed(stored)) {
        const loadedDraft = snapshot?.drafts[draftName]?.value;
        const decoded = await openJournal(account, key, draftName, stored);
        if (same(decoded, value) || (loadedDraft && same(decoded, loadedDraft)))
          transaction.draft = { key: draftName, value: stored };
      }
      return changes;
    }, transaction);
    // The save is already durably encrypted on this device. Populate the
    // Contents immediately from that committed local version, not the next poll.
    const committed = await load(account).catch(() => null);
    if (!committed || !mounted.current) return;
    const names = new Set([...Object.keys(committed.documents), ...committed.pending.map(op => op.key), ...Object.keys(committed.conflicts)].filter(journalPage));
    const saved = await Promise.all([...names].map(async name => {
      const envelope = visible(committed, name);
      if (!isSealed(envelope)) return undefined;
      const original = committed.documents[name]?.value as SavedPage | null | undefined;
      try {
        const known = cache.current;
        if (known.get(name)?.sealed !== envelope.sealed)
          known.set(name, { sealed: envelope.sealed, value: openJournal<DiaryPage>(account, key, name, envelope) });
        const page = await known.get(name)!.value;
        return [name, page, { number: envelope.number ?? original?.number, modifiedAt: envelope.modifiedAt ?? original?.modifiedAt }] as [string, DiaryPage, { number?: number; modifiedAt?: string }];
      } catch { return undefined; }
    }));
    if (mounted.current) setSnapshot(previous => {
      if (previous?.keyId !== key.id || previous.unreadable) return previous;
      const drafts = { ...previous.drafts };
      if (!committed.drafts?.["diary:" + day]) delete drafts["diary:" + day];
      return { ...previous, drafts, data: journalData(saved.filter(page => page !== undefined)) };
    });
  };

  const styleContents = async (day: string, slot: number, change: Partial<DiaryFormatting>) => {
    if (!key || snapshot?.unreadable) return;
    const name = pageKey(day, slot);
    await write(async state => {
      const page = await savedPage(state, key, name);
      return page ? { [name]: await sealJournal(account, key, name, updateContentsFormat(page, change)) } : {};
    });
  };

  return {
    loaded: !!store, contentsLoading: !snapshot || (!store?.lastSync && !Object.keys(snapshot.data.diaryStyles ?? {}).length && (status === "pending" || status === "syncing" || status === "loading")), contentsOffline: !store?.lastSync && (status === "saved locally" || status === "action required"), ready: ready && snapshot?.keyId === key?.id,
    migrationError, keyError, panel, submit, lock, account, rememberFailed,
    diagnosticSteps, diagnosticsEnabled, trace,
    syncPending: !!store?.pending.some(p => journalPage(p.key)),
    retry: () => key && vault?.scheme === "device-v2" ? finishMigration(key, vault as DeviceVault) : openWithAccount(true),
    data: snapshot?.data ?? emptyCycleData(), draft: (day: string) => ({ ...storage, cached: snapshot?.drafts["diary:" + day] }),
    conflicts: Object.values(store?.conflicts ?? {}).filter(conflict => journalPage(conflict.operation.key)),
    readConflict: async (name: string, value: Value) => key && isSealed(value) ? openJournal<DiaryPage>(account, key, name, value) : null,
    resolve, save, styleContents, unreadable: snapshot?.unreadable === true,
  };
}
