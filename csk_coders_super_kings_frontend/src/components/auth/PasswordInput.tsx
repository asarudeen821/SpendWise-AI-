import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  id: string;
  /** 'button': a "Show" / "Hide" text button beside the field (default). 'icon': an eye icon inside the field. */
  reveal?: 'button' | 'icon';
};

/** Password field with a way to show what was typed: a "Show" / "Hide" button beside it, or an eye icon inside it. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ id, reveal = 'button', className, ...props }, ref) => {
    const [visible, setVisible] = useState(false);

    if (reveal === 'icon') {
      const Icon = visible ? EyeOff : Eye;
      return (
        <div className="relative">
          <Input
            ref={ref}
            id={id}
            type={visible ? 'text' : 'password'}
            className={cn('pr-11', className)}
            {...props}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-1 my-auto grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-controls={id}
            aria-pressed={visible}
            aria-label={visible ? 'Hide password' : 'Show password'}
            title={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible((v) => !v)}
          >
            <Icon className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      );
    }

    return (
      <div className="flex gap-2">
        <Input
          ref={ref}
          id={id}
          type={visible ? 'text' : 'password'}
          className={className}
          {...props}
        />
        <Button
          type="button"
          variant="outline"
          className="w-[72px] shrink-0 font-medium"
          aria-controls={id}
          aria-pressed={visible}
          aria-label={visible ? 'Hide password' : 'Show password'}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? 'Hide' : 'Show'}
        </Button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';
