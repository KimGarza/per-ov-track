export const normalizeEmail = (value: string) => value.trim().toLowerCase();
export const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
export const passwordRequirements = 'At least 8 characters, including uppercase, lowercase, a number, and a symbol.';
const passwordRules = [
  ['Use at least 8 characters.', (value: string) => value.length >= 8],
  ['Use no more than 256 characters.', (value: string) => value.length <= 256],
  ['Add an uppercase letter.', (value: string) => /[A-Z]/.test(value)],
  ['Add a lowercase letter.', (value: string) => /[a-z]/.test(value)],
  ['Add a number.', (value: string) => /[0-9]/.test(value)],
  ['Add a symbol.', (value: string) => /[^A-Za-z0-9]/.test(value)],
] as const;
export const missingPasswordRules = (value: string) =>
  passwordRules.filter(([, matches]) => !matches(value)).map(([label]) => label);
export const validPassword = (value: string) => missingPasswordRules(value).length === 0;

export const passwordResetResendDelayMs = 60_000;
