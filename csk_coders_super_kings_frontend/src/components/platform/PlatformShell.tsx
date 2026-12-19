import { LogOut, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';

/** The staff console's own frame (not the company AppShell): a dark top bar and the page. */
export function PlatformShell({ userName, children }: { userName: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#FAF6F5] text-[#20212B]">
      <header className="sticky top-0 z-30 bg-[#20212B] text-white">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-3 px-4 sm:px-6">
          <ShieldCheck className="size-5 shrink-0 text-[#D2ADA8]" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate font-heading text-base font-semibold">
            SpendWise staff console
          </p>
          <p className="hidden truncate text-sm text-slate-300 sm:block">{userName}</p>
          <Button
            asChild
            variant="outline"
            className="h-10 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white focus-visible:ring-white"
          >
            <Link to={paths.companies}>
              <LogOut aria-hidden="true" />
              Exit
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
