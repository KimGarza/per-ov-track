import { ApiError, apiPost } from './api';

export type AgeBand = 'under13' | '13to17' | '18plus';

export function ageBandFor(value: string): AgeBand | undefined {
  if (!/^\d{1,3}$/.test(value.trim())) return undefined;
  const age = Number(value);
  if (age > 125) return undefined;
  return age < 13 ? 'under13' : age < 18 ? '13to17' : '18plus';
}

export async function requestParentNotice(parentEmail: string) {
  return apiPost<{ sent: boolean }>('/auth/enrollment', { action: 'request-parent', parentEmail }, { timeoutMs: 18000 });
}

export async function authorizeAge(input: {
  ageBand: AgeBand;
  method: 'native' | 'federated';
  email?: string;
  parentCode?: string;
}) {
  try {
    const response = await apiPost<{ ticket: string }>('/auth/enrollment', { action: 'authorize', ...input });
    if (!/^[\w-]{43}$/.test(response.ticket)) throw new Error('Enrollment confirmation was incomplete.');
    return response.ticket;
  } catch (error) {
    if (error instanceof ApiError && error.status === 403)
      throw new Error('This parent approval code is invalid, expired, or for a different email.');
    throw error;
  }
}
