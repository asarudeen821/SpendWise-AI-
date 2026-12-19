import * as React from 'react';
import { SPOTLIGHT_TILE, trackSpotlight } from '@/lib/spotlight';
import { cn } from '@/lib/utils';

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Draw the full redesign tile (border, white, shadow), not just the light. */
  tile?: boolean;
}

/**
 * Redesign "SpotlightCard": a card whose border and surface light up where the pointer is.
 * Pure CSS (see .sw-spotlight in globals.css); the pointer position is passed in as CSS variables.
 */
export const SpotlightCard = React.forwardRef<HTMLDivElement, SpotlightCardProps>(
  ({ className, onPointerMove, tile = false, ...props }, ref) => (
    <div
      ref={ref}
      onPointerMove={(e) => {
        trackSpotlight(e);
        onPointerMove?.(e);
      }}
      className={cn(tile ? SPOTLIGHT_TILE : 'sw-spotlight', className)}
      {...props}
    />
  ),
);
SpotlightCard.displayName = 'SpotlightCard';
