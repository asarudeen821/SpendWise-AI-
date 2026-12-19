import { forwardRef, type InputHTMLAttributes } from 'react';
import { Input } from '@/components/ui/input';
import { usePerson } from '@/hooks/useManual';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  /** The current text, to look up. */
  text: string;
}

/** An email box that says who it is: "Meera Iyer · Design · App owner". */
export const PersonInput = forwardRef<HTMLInputElement, Props>(({ text, ...props }, ref) => {
  const person = usePerson(text);
  return (
    <div className="grid gap-1.5">
      <Input
        ref={ref}
        type="email"
        inputMode="email"
        autoComplete="off"
        placeholder="name@company.com"
        {...props}
      />
      {person.data ? (
        <p className="text-xs text-muted-foreground">
          {[person.data.name, person.data.department, person.data.role].filter(Boolean).join(' · ')}
        </p>
      ) : person.isSuccess && person.data === null ? (
        <p className="text-xs font-medium text-warning">
          No one in your company has this email yet.
        </p>
      ) : null}
    </div>
  );
});
PersonInput.displayName = 'PersonInput';
