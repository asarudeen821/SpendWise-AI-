import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { paths } from '@/lib/paths';

/** Dashed full-width card: "Add a new company". Wording from the design board. */
export function AddCompanyCard() {
  return (
    <Link
      to={paths.newCompany}
      className="flex min-h-11 items-center gap-3 rounded-card border border-dashed border-border bg-card px-4 py-3.5 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
    >
      <span
        aria-hidden="true"
        className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
      >
        <Plus className="size-4" />
      </span>
      <span>
        <span className="block text-sm font-semibold text-primary">Add a new company</span>
        <span className="block text-xs text-muted-foreground">
          For another company or client you manage
        </span>
      </span>
    </Link>
  );
}
