import { developmentBrowserHeaders } from '@/src/services/developmentAccess';
/**
 * Base URL is the HTTPS API Gateway stage URL, e.g. https://<api-id>.execute-api.us-east-1.amazonaws.com/dev
 * Expo inlines EXPO_PUBLIC_* at bundle time. This is public configuration, never a secret.
 */
const configuredBaseUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');

export function getApiBaseUrl(): string | undefined {
  return configuredBaseUrl;
}

async function apiRequest<T>(path: string, options: { token?: string; timeoutMs?: number; method?: string; body?: unknown } = {}): Promise<T> {
  if (!configuredBaseUrl) throw new Error('EXPO_PUBLIC_API_URL is not configured for this build.');
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('API path must start with a single slash.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10000);
  try {
    const response = await fetch(`${configuredBaseUrl}${path}`, {
      method: options.method ?? 'GET', body: options.body === undefined ? undefined : JSON.stringify(options.body),
      headers: { ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...developmentBrowserHeaders(), ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`API request failed (HTTP ${response.status})`);
    return await response.json() as T;
  } finally {
    clearTimeout(timer);
  }
}

export function apiGet<T>(path: string, options: { token?: string; timeoutMs?: number } = {}) { return apiRequest<T>(path, options); }
export function apiPost<T>(path: string, body: unknown, options: { token?: string; timeoutMs?: number } = {}) { return apiRequest<T>(path, { ...options, method: 'POST', body }); }

export function checkApiHealth(): Promise<{ status: string }> {
  return apiGet('/health');
}
