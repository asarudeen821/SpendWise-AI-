import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { Membership } from '@/api/auth';
import { updateMe } from '@/api/me';
import { paths } from '@/lib/paths';
import { session, setLastCompanySlug } from '@/lib/session';

/** Tell the server which company was opened. History only, so a failure is ignored. */
export function recordLastOpened(companyId: string): void {
  updateMe({ lastMerchantId: companyId }).catch(() => {
    /* not worth interrupting the person for */
  });
}

/**
 * Opens a company: makes it current (sent as X-Merchant-Id from now on), remembers it,
 * records it on the server in the background, and goes to its overview.
 * Also meant for the sidebar company switcher.
 */
export function useOpenCompany() {
  const navigate = useNavigate();
  const [openingId, setOpeningId] = useState<string | null>(null);

  const open = useCallback(
    (membership: Membership, options: { replace?: boolean } = {}) => {
      setOpeningId(membership.companyId);
      try {
        session.setCompany(membership.companyId);
        setLastCompanySlug(membership.slug);
        recordLastOpened(membership.companyId);
        navigate(paths.overview(membership.slug), { replace: options.replace });
      } catch {
        setOpeningId(null);
        toast.error(`Couldn't open ${membership.name}. Try again.`);
      }
    },
    [navigate],
  );

  return { open, openingId };
}
