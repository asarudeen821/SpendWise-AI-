import { Button } from '@/components/ui/button';

interface Props {
  count: number;
  /** Hidden, not just disabled, when the person can't change every ticked app. */
  canChangeOwner: boolean;
  onChangeOwner: () => void;
  onExport: () => void;
  onClear: () => void;
}

/** Appears when rows are ticked: "3 selected" with Change owner and Export. */
export function BulkBar({ count, canChangeOwner, onChangeOwner, onExport, onClear }: Props) {
  return (
    <div
      role="region"
      aria-label="Actions for selected apps"
      className="flex flex-wrap items-center gap-3 border-b border-border bg-primary/5 px-4 py-2.5"
    >
      <p className="text-sm font-semibold" role="status">
        {count} selected
      </p>
      {canChangeOwner && (
        <Button size="sm" variant="outline" onClick={onChangeOwner}>
          Change owner
        </Button>
      )}
      {/* Named apart from the toolbar's Export, which exports the whole filtered list */}
      <Button size="sm" variant="outline" onClick={onExport} aria-label="Export selected apps">
        Export
      </Button>
      <button
        type="button"
        onClick={onClear}
        className="rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Clear selection
      </button>
    </div>
  );
}
