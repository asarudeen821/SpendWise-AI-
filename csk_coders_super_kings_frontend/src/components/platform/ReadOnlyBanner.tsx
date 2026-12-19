import { Eye } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';
import { session } from '@/lib/session';
import { staffView, type StaffView } from '@/lib/staffView';

/**
 * Yellow strip on top of a company while SpendWise staff view it read-only.
 * Exit drops the token and goes back to the staff console; the view also ends on its own at expiresAt.
 */
export function ReadOnlyBanner({ view }: { view: StaffView }) {
  const navigate = useNavigate();

  useEffect(() => {
    const exit = () => {
      staffView.end();
      session.setCompany(null);
      navigate(paths.platform, { replace: true });
    };
    const left = new Date(view.expiresAt).getTime() - Date.now();
    const id = setTimeout(
      () => {
        exit();
        toast('The read-only view has ended');
      },
      Math.max(0, left),
    );
    return () => clearTimeout(id);
  }, [view, navigate]);

  const exit = () => {
    staffView.end();
    session.setCompany(null);
    navigate(paths.platform);
  };

  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#F59E0B]/40 bg-[#FEF3C7] px-4 py-2 text-sm text-[#78350F]"
    >
      <Eye className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 font-medium">Viewing {view.name} as staff · read only</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-10 border-[#B45309]/40 bg-white text-[#78350F] hover:bg-white/80"
        onClick={exit}
      >
        Exit
      </Button>
    </div>
  );
}
