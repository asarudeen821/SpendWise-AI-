import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;

interface DialogContentProps extends React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  /** 'left' makes it a slide-in drawer (mobile menu). */
  placement?: 'center' | 'left' | 'top' | 'right';
}

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, placement = 'center', ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="sw-overlay fixed inset-0 z-50 bg-foreground/50" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed z-50 bg-card shadow-lg focus-visible:outline-none',
        `sw-dialog sw-dialog-${placement}`,
        placement === 'center' &&
          'left-1/2 top-1/2 w-[calc(100vw-2rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-card border border-border p-6',
        placement === 'top' &&
          'left-1/2 top-[12vh] w-[calc(100vw-2rem)] max-w-[560px] -translate-x-1/2 rounded-card border border-border',
        placement === 'right' &&
          'inset-y-0 right-0 w-full max-w-[460px] overflow-y-auto border-l border-border',
        placement === 'left' && 'inset-y-0 left-0 w-[280px] max-w-[85vw]',
        className,
      )}
      {...props}
    />
  </DialogPrimitive.Portal>
));
DialogContent.displayName = 'DialogContent';
