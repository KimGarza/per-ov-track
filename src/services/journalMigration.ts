import { randomUUID } from "expo-crypto";
import { apiGet, apiPost } from "./api";
import { openJournal, sealJournal, type JournalKey } from "./journalCrypto";
import { legacyPages, pageKey } from "./journalRecords";
import type { DiaryStyle } from "@/utils/cycle";

type Legacy = { diary?: string; diaryStyle?: DiaryStyle } | null;
type LegacyDay = {
  revision: number;
  generation: number;
  pages: Legacy;
  archive: { id: string; local: Legacy; remote: Legacy } | null;
};

export async function migrateJournal(token: string, account: string, key: JournalKey, active: () => boolean) {
  for (let count = 0; count < 10000 && active(); count++) {
    const { date } = await apiGet<{ date: string | null }>("/sync?journalMigration=1", { token });
    if (!date || !active()) return;
    const legacy = await apiGet<LegacyDay>("/sync?journalMigration=" + encodeURIComponent(date), { token });
    const live = legacyPages(legacy.pages);
    const local = legacyPages(legacy.archive?.local ?? null);
    const remote = legacyPages(legacy.archive?.remote ?? null);
    const slots = legacy.archive ? new Set([...Object.keys(local), ...Object.keys(remote)]) : new Set(Object.keys(live));
    const pages = Object.fromEntries(await Promise.all([...slots].map(async part => {
      const slot = Number(part);
      const name = legacy.archive ? `journal-history:${date}:${slot}:${legacy.archive.id}` : pageKey(date, slot);
      const value = legacy.archive ? { local: local[slot], remote: remote[slot] } : live[slot];
      const sealed = await sealJournal(account, key, name, value);
      const roundTrip = await openJournal(account, key, name, sealed);
      if (JSON.stringify(roundTrip) !== JSON.stringify(value)) throw new Error("Journal migration verification failed");
      return [part, sealed];
    })));
    if (!active()) return;
    await apiPost("/sync", {
      id: randomUUID(), version: 1, action: "journal-migrate", day: date,
      generation: legacy.generation, revision: legacy.revision, archive: legacy.archive?.id, pages,
    }, { token, timeoutMs: 20000 });
  }
  if (active()) throw new Error("More saved pages remain. Resume journal migration.");
}

type OldPage = { key: string; revision: string | number; value: import("./journalCrypto").SealedJournal };

// Each verified page is its own checkpoint. A lost response can safely restart at journal-next.
export async function resealJournal(token: string, account: string, key: JournalKey, expected: string,
  active: () => boolean) {
  while (active() && key.previous) {
    const { item } = await apiPost<{ item: OldPage | null }>("/sync", { action: "journal-next", expected }, { token });
    if (!item || !active()) return;
    const value = await openJournal(account, key, item.key, item.value);
    const page = await sealJournal(account, key, item.key, value);
    const check = await openJournal(account, key, item.key, page);
    if (JSON.stringify(check) !== JSON.stringify(value)) throw Error("Journal verification failed");
    if (!active()) return;
    await apiPost("/sync", { action: "journal-reseal", expected, name: item.key,
      revision: Number(item.revision), page }, { token, timeoutMs: 20000 });
  }
}
