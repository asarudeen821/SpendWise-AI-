// Initials avatars. The palette and the suggestion rules match the backend (lib/avatar.ts),
// so what the dialog suggests is what the server would have picked.

export const AVATAR_COLOURS = [
  { value: '#2563EB', name: 'Blue' },
  { value: '#7C3AED', name: 'Violet' },
  { value: '#DB2777', name: 'Pink' },
  { value: '#DC2626', name: 'Red' },
  { value: '#EA580C', name: 'Orange' },
  { value: '#16A34A', name: 'Green' },
  { value: '#0D9488', name: 'Teal' },
  { value: '#475569', name: 'Slate' },
] as const;

export type AvatarColour = (typeof AVATAR_COLOURS)[number]['value'];

export const isAvatarColour = (value: string): value is AvatarColour =>
  AVATAR_COLOURS.some((c) => c.value === value.toUpperCase());

export const colourName = (value: string) =>
  AVATAR_COLOURS.find((c) => c.value === value.toUpperCase())?.name ?? 'Custom';

/** "Kavya Rao" -> "KR", "priya" -> "P", "  " -> "?" (same as the server). */
export function suggestedInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w));
  if (!words.length) return '?';
  const first = words[0]![0]!;
  const last = words.length > 1 ? words[words.length - 1]![0]! : '';
  return (first + last).toUpperCase();
}

/** 1 to 3 capital letters, any alphabet. */
export const INITIALS_PATTERN = /^\p{Lu}{1,3}$/u;

/** Keeps letters only, upper-cased, at most 3. */
export const cleanInitials = (value: string) =>
  Array.from(value.toUpperCase().replace(/[^\p{L}]/gu, ''))
    .slice(0, 3)
    .join('');

/**
 * The colour the server gives a user until they choose one: sha256(userId), first 4 bytes as an
 * unsigned big-endian number, modulo the palette size. Null where Web Crypto isn't available.
 */
export async function suggestedColour(userId: string): Promise<AvatarColour | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(userId));
    const n = new DataView(digest).getUint32(0, false);
    return AVATAR_COLOURS[n % AVATAR_COLOURS.length]!.value;
  } catch {
    return null;
  }
}
