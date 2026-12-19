import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SampleDataBannerProps {
  onUse: () => void;
  loading: boolean;
  disabled?: boolean;
}

/** "No file handy?" Loads a realistic sample company and moves on. */
export function SampleDataBanner({ onUse, loading, disabled }: SampleDataBannerProps) {
  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-[#20212B] p-5 text-white sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10">
          <Sparkles className="size-5 text-[#fed7a5]" aria-hidden="true" />
        </span>
        <p className="text-sm text-white/75">
          <span className="block text-base font-semibold text-white">
            No file handy? Try a realistic sample company
          </span>
          Explore SpendWise first. Swap in your data whenever you're ready.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={onUse}
        disabled={loading || disabled}
        className="w-full shrink-0 border-white bg-white text-[#20212B] hover:bg-white/90 sm:w-auto"
      >
        {loading ? 'Loading sample…' : 'Use sample data'}
      </Button>
    </div>
  );
}
