/*
 * Pure rules for the 6-box code input. The code is one string of 0–6 digits
 * ("482"); box i shows value[i]. Kept apart from React so every case is unit-tested.
 */

export interface OtpChange {
  value: string;
  /** Box to focus after the change. */
  focus: number;
}

/**
 * Typing, pasting or OS autofill at box `index`.
 * Non-digits are dropped. One digit replaces just that box; a full code always
 * fills from box 1; a shorter paste fills from the box it was pasted into.
 */
export function insertDigits(
  value: string,
  index: number,
  input: string,
  length: number,
): OtpChange {
  const digits = input.replace(/\D/g, '');
  if (!digits) return { value, focus: index };

  const at = digits.length >= length ? 0 : Math.min(index, value.length);

  if (digits.length === 1) {
    const next = (value.slice(0, at) + digits + value.slice(at + 1)).slice(0, length);
    return { value: next, focus: Math.min(at + 1, length - 1) };
  }

  const next = (value.slice(0, at) + digits).slice(0, length);
  return { value: next, focus: Math.min(next.length, length - 1) };
}

/**
 * Backspace at box `index`: a filled box is cleared and keeps focus;
 * an empty box clears the one before it and moves there.
 */
export function removeDigit(value: string, index: number): OtpChange {
  const at = index < value.length ? index : index - 1;
  if (at < 0) return { value, focus: 0 };
  return { value: value.slice(0, at) + value.slice(at + 1), focus: at };
}

/**
 * What the user just typed into a box that may already hold a digit.
 * Works whether the caret was before or after the old digit.
 */
export function typedText(boxValue: string, previousDigit: string): string {
  if (!previousDigit) return boxValue;
  if (boxValue.startsWith(previousDigit)) return boxValue.slice(previousDigit.length);
  if (boxValue.endsWith(previousDigit)) return boxValue.slice(0, -previousDigit.length);
  return boxValue;
}
