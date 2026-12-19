import { cn } from '@/lib/utils';
import { tileColour } from './companyPicker';

interface CompanyTileProps {
  name: string;
  slug: string;
  logoUrl?: string | null;
  className?: string;
}

/** Company logo, or its first letter on a colour that stays the same for that company. Decorative. */
export function CompanyTile({ name, slug, logoUrl, className }: CompanyTileProps) {
  const base = cn('grid size-[34px] shrink-0 place-items-center rounded-lg', className);
  if (logoUrl) {
    return <img src={logoUrl} alt="" className={cn(base, 'object-cover')} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(base, 'font-heading text-sm font-semibold text-white')}
      style={{ backgroundColor: tileColour(slug) }}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
