import crypto from 'crypto';
import sharp from 'sharp';

/** Colours a user may pick for an initials avatar (white text reads on all of them). */
export const PALETTE = ['#2563EB', '#7C3AED', '#DB2777', '#DC2626', '#EA580C', '#16A34A', '#0D9488', '#475569'] as const;
export type PaletteColour = (typeof PALETTE)[number];

export const AVATAR_SIZE = 256;

/** "Kavya Rao" -> "KR", "priya" -> "P", "  " -> "?" */
export function defaultInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/** The same user always gets the same colour until they choose one. */
export function defaultColour(userId: string): PaletteColour {
  const n = crypto.createHash('sha256').update(userId).digest().readUInt32BE(0);
  return PALETTE[n % PALETTE.length];
}

export type AvatarOut =
  | { kind: 'PHOTO'; url: string }
  | { kind: 'INITIALS'; initials: string; colour: string };

export function serializeAvatar(u: {
  id: string;
  name: string;
  avatarKind?: 'PHOTO' | 'INITIALS' | null;
  avatarUrl?: string | null;
  avatarInitials?: string | null;
  avatarColor?: string | null;
}): AvatarOut {
  if (u.avatarKind === 'PHOTO' && u.avatarUrl) return { kind: 'PHOTO', url: u.avatarUrl };
  return {
    kind: 'INITIALS',
    initials: u.avatarInitials ?? defaultInitials(u.name),
    colour: u.avatarColor && (PALETTE as readonly string[]).includes(u.avatarColor) ? u.avatarColor : defaultColour(u.id),
  };
}

/**
 * Square-crop to 256x256 WebP around the most interesting area. rotate() applies the EXIF
 * orientation; re-encoding drops all metadata (EXIF GPS etc.). The pixel cap stops decompression bombs.
 */
export async function cropAvatar(input: Buffer): Promise<{ image: Buffer; mime: 'image/webp' }> {
  const image = await sharp(input, { limitInputPixels: 40_000_000, failOn: 'error' })
    .rotate()
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: sharp.strategy.attention })
    .webp({ quality: 85 })
    .toBuffer();
  return { image, mime: 'image/webp' };
}
