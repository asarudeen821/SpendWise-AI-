// Password rules for Sign up. The zod schema and the live meter both use these,
// so what the meter says and what submit accepts never disagree.

/** Design board: "At least 10 characters". */
export const PASSWORD_MIN_LENGTH = 10;

export const PASSWORD_MESSAGES = {
  required: 'Create a password',
  length: `Use at least ${PASSWORD_MIN_LENGTH} characters`,
  number: 'Add at least one number',
  email: "Don't use your email as your password",
} as const;

export type PasswordLevel = 'empty' | 'weak' | 'okay' | 'strong';

export interface PasswordCheck {
  longEnough: boolean;
  hasNumber: boolean;
  notEmail: boolean;
  level: PasswordLevel;
  /** Short hints for the meter, e.g. ["add a number"]. */
  missing: string[];
}

export const hasNumber = (password: string) => /\d/.test(password);

/** True when the password is, or contains, the email or the part before the @. */
export function usesEmail(password: string, email: string): boolean {
  const pw = password.trim().toLowerCase();
  const address = email.trim().toLowerCase();
  if (!pw || !address) return false;
  const local = address.split('@')[0] ?? '';
  return pw === address || (local.length >= 4 && pw.includes(local));
}

/** minLength: Create account asks for 10; joining from an invite asks for 8, as the invite API does. */
export function checkPassword(
  password: string,
  email: string,
  minLength: number = PASSWORD_MIN_LENGTH,
): PasswordCheck {
  const longEnough = password.length >= minLength;
  const number = hasNumber(password);
  const notEmail = !usesEmail(password, email);

  const missing = [
    longEnough ? null : `use ${minLength}+ characters`,
    number ? null : 'add a number',
    notEmail ? null : "don't use your email",
  ].filter((hint): hint is string => hint !== null);

  let level: PasswordLevel = 'weak';
  if (!password) level = 'empty';
  else if (missing.length === 0) {
    const mixed = /[a-z]/.test(password) && /[A-Z]/.test(password) && /[^A-Za-z0-9]/.test(password);
    level = password.length >= 14 || mixed ? 'strong' : 'okay';
  }

  return { longEnough, hasNumber: number, notEmail, level, missing };
}
