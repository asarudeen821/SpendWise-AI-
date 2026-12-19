import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  [
    'sw-btn inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control font-semibold',
    'transition-colors disabled:pointer-events-none disabled:opacity-60 cursor-pointer',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        // sw-btn-* name each variant for its look in design.css (classes only; no behaviour)
        default: 'sw-btn-primary bg-primary text-primary-foreground hover:bg-primary-hover',
        outline: 'sw-btn-outline border border-input bg-card text-foreground hover:bg-background',
        danger: 'sw-btn-danger bg-danger text-white hover:bg-danger/90',
        'danger-outline':
          'sw-btn-danger-outline border border-danger/40 bg-card text-danger hover:bg-danger-soft',
        ghost: 'sw-btn-ghost text-foreground hover:bg-background',
        link: 'sw-btn-link text-primary underline underline-offset-2 hover:text-primary-hover',
      },
      size: {
        default: 'h-11 px-4 text-sm',
        sm: 'h-10 px-3 text-sm',
        link: 'h-auto p-0 text-xs font-medium',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
