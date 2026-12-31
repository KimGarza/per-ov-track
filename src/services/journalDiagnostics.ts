// Developer-only, in-memory journal progress. Do not include data, keys, passwords,
// recovery codes, account identifiers, response bodies, or arbitrary error messages.
export type JournalDiagnosticStep = {
  id: number; label: string; state: "running" | "passed" | "failed" | "cancelled";
  started: number; ended?: number; progress?: number; detail?: string;
};
const knownMessages = new Set([
  "Invalid key settings", "Invalid recovery code", "Invalid journal key", "Wrong device key",
  "Journal key mismatch", "Could not verify journal setup", "Journal changed",
  "Journal status unavailable", "Journal password validation failed", "Older journal is locked", "Missing vault",
  "Journal update pending", "Saved pages still need to finish syncing.",
  "Connect and sign in again to continue.", "Development interruption",
  "Journal migration verification failed", "Journal verification failed",
  "Draft verification failed", "Journal page could not be decrypted", "More saved pages remain. Resume journal migration.",
  "Saved data could not be opened on this device.",
  "EXPO_PUBLIC_API_URL is not configured for this build.",
]);
const safeNames = new Set(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError",
  "AbortError", "TimeoutError", "ApiError", "CodedError", "OperationError",
  "InvalidAccessError", "InvalidStateError", "NotSupportedError", "DataError"]);
const safeReasons = new Set(["http", "network", "timeout", "invalid-response"]);
export function safeJournalError(error: unknown) {
  const e = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const name = typeof e.name === "string" && safeNames.has(e.name) ? e.name : "Unknown error";
  const details = [name];
  if (typeof e.status === "number" && Number.isInteger(e.status) && e.status >= 100 && e.status <= 599)
    details.push("HTTP " + e.status);
  if (typeof e.reason === "string" && safeReasons.has(e.reason)) details.push(e.reason);
  if (typeof e.code === "string" && /^(?:ERR_[A-Z_]{1,60}|ACCOUNT_DELETED|SIGNUP_REVIEW_REQUIRED|SQLITE_[A-Z_]{1,40})$/.test(e.code))
    details.push(e.code);
  if (typeof e.message === "string" && knownMessages.has(e.message)) details.push(e.message);
  else if (typeof e.message === "string") {
    if (/memory|allocat/i.test(e.message)) details.push("Memory or allocation error");
    else if (/decrypt|authenticat|tag mismatch/i.test(e.message)) details.push("Decryption or authentication error");
    else if (/keychain|keystore|securestore/i.test(e.message)) details.push("Secure storage error");
  }
  return details.join(" · ");
}

export function createJournalTrace(enabled: boolean, publish: (steps: JournalDiagnosticStep[]) => void, clock = Date.now) {
  let steps: JournalDiagnosticStep[] = [];
  let sequence = 0;
  const update = (id: number, change: Partial<JournalDiagnosticStep>) => {
    if (!enabled || !steps.some(step => step.id === id)) return;
    steps = steps.map(step => step.id === id ? { ...step, ...change } : step);
    publish(steps);
  };
  return {
    enabled,
    reset() { if (enabled) { steps = []; publish(steps); } },
    start(label: string) {
      if (!enabled) return -1;
      const id = ++sequence;
      steps = [...steps, { id, label, state: "running", started: clock() }];
      publish(steps);
      return id;
    },
    cancel(id: number) { if (steps.some(step => step.id === id && step.state === "running")) update(id, { state: "cancelled", ended: clock(), detail: "Superseded by another journal refresh" }); },
    pass(id: number) { update(id, { state: "passed", ended: clock() }); },
    fail(id: number, error: unknown) { update(id, { state: "failed", ended: clock(), detail: safeJournalError(error) }); },
    progress(id: number, fraction: number) {
      if (!enabled || !Number.isFinite(fraction)) return;
      const progress = Math.max(0, Math.min(100, Math.floor(fraction * 100)));
      const step = steps.find(row => row.id === id);
      if (step?.state === "running" && progress !== step.progress) update(id, { progress });
    },
    async run<T>(label: string, action: (progress: (fraction: number) => void) => T | Promise<T>): Promise<T> {
      if (!enabled) return action(() => {});
      const id = this.start(label);
      try {
        // Yield a frame before heavy native/JS work so the active stage can render.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const value = await action(fraction => this.progress(id, fraction));
        this.pass(id);
        return value;
      } catch (error) {
        this.fail(id, error);
        throw error;
      }
    },
  };
}
export type JournalTrace = ReturnType<typeof createJournalTrace>;
export async function journalStep<T>(trace: JournalTrace | undefined, label: string, action: (progress: (fraction: number) => void) => T | Promise<T>): Promise<T> {
  return trace?.enabled ? trace.run(label, action) : action(() => {});
}
export function journalDiagnosticText(steps: JournalDiagnosticStep[], now: number) {
  return steps.map(step => {
    const elapsed = Math.max(0, (step.ended ?? now) - step.started);
    return [step.state.toUpperCase(), step.label, (elapsed / 1000).toFixed(1) + "s",
      step.progress === undefined ? "" : step.progress + "%", step.detail ?? ""].filter(Boolean).join(" | ");
  }).join("\n");
}
