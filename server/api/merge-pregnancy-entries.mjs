// Preserve independent additions and edits. A competing edit to the same entry
// is returned to the caller as a conflict instead of discarding either version.
export function mergePregnancyEntries(base, local, remote, equal) {
  const baseIds = new Map(base.map((entry, index) => [entry.id ?? "legacy:" + index, entry]));
  const identify = entries => {
    const unused = new Set(baseIds.keys());
    return new Map(entries.map((entry, index) => {
      if (entry.id) return [entry.id, entry];
      const old = [...unused].find(id => equal(baseIds.get(id), entry));
      if (old !== undefined) unused.delete(old);
      return [old ?? "unidentified:" + index, entry];
    }));
  };
  const localIds = identify(local);
  const remoteIds = identify(remote);
  // Old clients may edit entries without IDs. Give a conflict rather than
  // guessing whether an unmatched legacy item was added or replaced.
  if ([...localIds.keys(), ...remoteIds.keys()].some(id => id.startsWith("unidentified:"))) return undefined;
  const result = new Map(remoteIds);
  for (const id of new Set([...baseIds.keys(), ...localIds.keys()])) {
    const before = baseIds.get(id);
    const change = localIds.get(id);
    const saved = remoteIds.get(id);
    if (equal(before, change)) continue;
    if (!equal(before, saved) && !equal(change, saved)) return undefined;
    if (change) result.set(id, change);
    else result.delete(id);
  }
  return [...result.values()];
}

export function mergePregnancyReport(base, local, remote, equal) {
  if (!base || !local || !remote) return undefined;
  if (Boolean(local.resolved) !== Boolean(remote.resolved) &&
      (Boolean(local.resolved) !== Boolean(base.resolved) || Boolean(remote.resolved) !== Boolean(base.resolved)))
    return undefined;
  const result = { ...remote };
  for (const field of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (equal(base[field], local[field])) continue;
    if (equal(base[field], remote[field]) || equal(local[field], remote[field])) {
      if (field in local) result[field] = local[field];
      else delete result[field];
      continue;
    }
    if (field !== "tests" && field !== "statusEvents") return undefined;
    const merged = mergePregnancyEntries(base[field] ?? [], local[field] ?? [], remote[field] ?? [], equal);
    if (!merged || merged.length > 100) return undefined;
    result[field] = merged;
  }
  return result;
}
