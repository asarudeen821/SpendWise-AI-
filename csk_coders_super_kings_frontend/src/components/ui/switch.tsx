import * as React from 'react';
import { cn } from '@/lib/utils';

interface SwitchProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * On/off switch (role="switch"). Space and Enter toggle it, like any button.
 *
 * "Sleepy blob" look: the knob is a little blob with a face. Off, it dozes (eyes shut, a soft
 * "z" drifts up); on, it wakes (eyes open) and the track lights up. The blob stretches as it
 * slides across. Decoration only: the face is hidden from screen readers, and the motion stops
 * for people who ask for less motion (styles in design.css, .sw-switch).
 */
export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'sw-switch relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="sw-switch-blob">
        <span className="sw-switch-eye" />
        <span className="sw-switch-eye" />
      </span>
      <span aria-hidden="true" className="sw-switch-z">
        z
      </span>
    </button>
  ),
);
Switch.displayName = 'Switch';
