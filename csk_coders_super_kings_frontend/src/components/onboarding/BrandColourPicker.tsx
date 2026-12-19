import type { UseFormRegisterReturn } from 'react-hook-form';
import { BRAND_COLOURS } from '@/lib/onboardingOptions';

/** Five swatches as real radio buttons: arrow keys move between them, each has a name. */
export function BrandColourPicker({ field }: { field: UseFormRegisterReturn<'brandColour'> }) {
  return (
    <fieldset className="grid gap-2.5">
      <legend className="mb-2.5 text-sm font-semibold">
        Brand colour{' '}
        <span className="font-normal text-muted-foreground">· used for buttons and highlights</span>
      </legend>
      <div className="flex flex-wrap gap-3">
        {BRAND_COLOURS.map((colour) => (
          <label key={colour.value} className="relative cursor-pointer" title={colour.name}>
            <input type="radio" value={colour.value} className="peer sr-only" {...field} />
            <span
              aria-hidden="true"
              className="block size-9 rounded-full ring-offset-2 ring-offset-card transition-shadow peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring motion-reduce:transition-none"
              style={{ backgroundColor: colour.value }}
            />
            <span className="sr-only">{colour.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
