import { useState } from 'react';
import type { Avatar } from '@/api/profile';
import { suggestedInitials } from '@/lib/avatar';
import { cn } from '@/lib/utils';

const SIZE = {
  sm: 'size-10 text-sm',
  md: 'size-14 text-lg',
  lg: 'size-20 text-2xl',
} as const;

interface UserAvatarProps {
  name: string;
  /** Without one, initials of the name on the brand colour. */
  avatar?: Avatar;
  size?: keyof typeof SIZE;
  className?: string;
}

/** A person's photo, or their initials on a coloured circle. Decorative: the name is always shown nearby. */
export function UserAvatar({ name, avatar, size = 'sm', className }: UserAvatarProps) {
  const photoUrl = avatar?.kind === 'PHOTO' ? avatar.url : null;
  // Remembers which URL failed, so a new photo gets a fresh try
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = photoUrl !== null && brokenUrl === photoUrl;

  const base = cn(
    'grid shrink-0 select-none place-items-center overflow-hidden rounded-full font-semibold',
    SIZE[size],
    className,
  );

  if (photoUrl && !broken) {
    return (
      <img
        src={photoUrl}
        alt=""
        aria-hidden="true"
        className={cn(base, 'object-cover')}
        onError={() => setBrokenUrl(photoUrl)}
      />
    );
  }

  const initials = avatar?.kind === 'INITIALS' ? avatar.initials : suggestedInitials(name);
  const colour = avatar?.kind === 'INITIALS' ? avatar.colour : undefined;
  return (
    <span
      aria-hidden="true"
      className={cn(base, colour ? 'text-white' : 'bg-primary/10 text-primary')}
      style={colour ? { backgroundColor: colour } : undefined}
    >
      {initials}
    </span>
  );
}
