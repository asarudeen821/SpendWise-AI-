import { Loader2 } from 'lucide-react';

/** Shown while the session check runs, so no screen flashes the wrong content. */
export function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center" role="status" aria-label="Loading">
      <Loader2
        className="size-6 animate-spin text-primary motion-reduce:animate-none"
        aria-hidden="true"
      />
    </div>
  );
}
