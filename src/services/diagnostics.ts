/** Developer-only diagnostics. Never include request bodies, credentials or health text. */
const recent: Record<string, unknown>[] = [];
export function reportError(
  stage: string,
  error: unknown,
  context: {
    status?: number | null;
    code?: string;
    requestId?: string;
    operationId?: string;
  } = {},
) {
  const detail = {
    stage,
    time: new Date().toISOString(),
    name: error instanceof Error ? error.name : "UnknownError",
    ...context,
  };
  recent.push(detail);
  if (recent.length > 100) recent.shift();
  // Network/SQL messages may contain private data; retain safe classification and stack locations only.
  const stack =
    error instanceof Error
      ? error.stack?.split("\n").slice(1, 9).join("\n")
      : undefined;
  console.warn("[Crimson diagnostic]", detail, stack ?? "");
}
export function userError(
  error: unknown,
  fallback = "Could not save your changes. Please try again.",
) {
  reportError("user-action", error);
  return fallback;
}
export function diagnosticEvents() {
  return [...recent];
}
