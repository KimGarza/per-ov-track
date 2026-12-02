export const normalizeEmail = (value: string) => value.trim().toLowerCase();
export const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
export const passwordRequirements = 'At least 12 characters, including uppercase, lowercase, a number, and a symbol.';
export function validPassword(value: string) {
  return value.length >= 12 && value.length <= 256 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value);
}
