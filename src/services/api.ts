import { reportError } from "./diagnostics";
import { developmentBrowserHeaders } from "@/src/services/developmentAccess";
/**
 * Base URL is the HTTPS API Gateway stage URL, e.g. https://<api-id>.execute-api.us-east-1.amazonaws.com/dev
 * Expo inlines EXPO_PUBLIC_* at bundle time. This is public configuration, never a secret.
 */
const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(
  /\/+$/,
  "",
);

export function getApiBaseUrl(): string | undefined {
  return configuredBaseUrl;
}

export class ApiError extends Error {
  constructor(
    public status: number | null,
    public reason: "http" | "network" | "timeout" | "invalid-response",
    message: string,
    public retryAfterSeconds?: number,
    public code?: string,
  ) {
    super(message);
  }
}

const rejectedSessions = new Set<(token: string) => void>();

export function rejectSession(token: string) {
  rejectedSessions.forEach(listener => listener(token));
}
export function onSessionRejected(listener: (token: string) => void) {
  rejectedSessions.add(listener);
  return () => { rejectedSessions.delete(listener); };
}

async function apiRequest<T>(
  path: string,
  options: {
    token?: string;
    timeoutMs?: number;
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  if (!configuredBaseUrl)
    throw new Error("EXPO_PUBLIC_API_URL is not configured for this build.");
  if (!path.startsWith("/") || path.startsWith("//"))
    throw new Error("API path must start with a single slash.");
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 10000,
  );
  try {
    const response = await fetch(`${configuredBaseUrl}${path}`, {
      method: options.method ?? "GET",
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      headers: {
        ...(options.body === undefined
          ? {}
          : { "Content-Type": "application/json" }),
        ...developmentBrowserHeaders(),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401 && options.token)
        rejectedSessions.forEach(listener => listener(options.token!));
      reportError("api-http", new Error("HTTP failure"), {
        status: response.status,
        requestId: response.headers?.get?.("x-amzn-requestid") ?? undefined,
      });
      const detail = response.status === 429 || (response.status === 403 && path === "/users/me/sync")
        ? await Promise.resolve().then(() => response.json()).catch(() => null) : null;
      const retry = detail?.retryAfterSeconds;
      throw new ApiError(
        response.status,
        "http",
        "The app service could not complete this request. Please try again.",
        Number.isSafeInteger(retry) && retry > 0 ? retry : undefined,
        detail?.error === "SIGNUP_REVIEW_REQUIRED" ? detail.error : undefined,
      );
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(
        response.status,
        "invalid-response",
        "The app service returned an unexpected response. Please try again.",
      );
    }
  } catch (error) {
    reportError("api-request", error);
    if (error instanceof ApiError) throw error;
    const timeout =
      !!error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "AbortError";
    throw new ApiError(
      null,
      timeout ? "timeout" : "network",
      timeout
        ? "The app service took too long to respond. Please try again."
        : "Could not reach the app service. Check your connection or try again shortly.",
    );
  } finally {
    clearTimeout(timer);
  }
}

export function apiGet<T>(
  path: string,
  options: { token?: string; timeoutMs?: number } = {},
) {
  return apiRequest<T>(path, options);
}
export function apiPost<T>(
  path: string,
  body: unknown,
  options: { token?: string; timeoutMs?: number } = {},
) {
  return apiRequest<T>(path, { ...options, method: "POST", body });
}

export function checkApiHealth(): Promise<{ status: string }> {
  return apiGet("/health");
}

export function apiDelete<T>(
  path: string,
  options: { token?: string; timeoutMs?: number; body?: unknown } = {},
) {
  return apiRequest<T>(path, { ...options, method: "DELETE" });
}


export function saveAccountPreferredName(token: string, name: string) {
  return apiRequest<{ preferredName: string | null }>("/users/me/profile-name", {
    method: "PATCH", token, body: { name },
  });
}
