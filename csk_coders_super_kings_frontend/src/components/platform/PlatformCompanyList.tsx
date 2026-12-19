import { Eye, Pause, Play } from 'lucide-react';
import type { PlatformCompany, PlatformCompanyStatus } from '@/api/platform';
import { Button } from '@/components/ui/button';
import { formatRelative } from '@/lib/formatRelative';
import { cn } from '@/lib/utils';
import { initials, PLAN_LABEL, STATUS_LABEL } from './platformFormat';

export interface RowActions {
  onView: (company: PlatformCompany) => void;
  onPause: (company: PlatformCompany) => void;
  onResume: (company: PlatformCompany) => void;
  /** The company whose read-only view is opening, if any. */
  opening: string | null;
}

const PILL: Record<PlatformCompanyStatus, string> = {
  ACTIVE: 'bg-[#047857]/10 text-[#047857]',
  TRIAL: 'bg-[#6E4848]/10 text-[#6E4848]',
  PAUSED: 'bg-[#B45309]/10 text-[#B45309]',
};

export function StatusPill({ status }: { status: PlatformCompanyStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        PILL[status],
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function CompanyLogo({ company }: { company: PlatformCompany }) {
  return company.logoUrl ? (
    <img src={company.logoUrl} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
  ) : (
    <span
      aria-hidden="true"
      className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#6E4848]/10 text-sm font-semibold text-[#6E4848]"
    >
      {initials(company.name)}
    </span>
  );
}

const lastActive = (c: PlatformCompany) =>
  c.lastActiveAt ? formatRelative(c.lastActiveAt) : 'Never';

function Actions({ company, actions }: { company: PlatformCompany; actions: RowActions }) {
  const paused = company.status === 'PAUSED';
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-10"
        aria-label={`View ${company.name} read-only`}
        disabled={actions.opening === company.id}
        onClick={() => actions.onView(company)}
      >
        <Eye aria-hidden="true" />
        {actions.opening === company.id ? 'Opening…' : 'View read-only'}
      </Button>
      {paused ? (
        <Button
          type="button"
          variant="outline"
          className="h-10"
          aria-label={`Resume ${company.name}`}
          onClick={() => actions.onResume(company)}
        >
          <Play aria-hidden="true" />
          Resume
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="h-10 text-[#C42A45] hover:text-[#C42A45]"
          aria-label={`Pause ${company.name}`}
          onClick={() => actions.onPause(company)}
        >
          <Pause aria-hidden="true" />
          Pause
        </Button>
      )}
    </div>
  );
}

/** 768px and up. */
export function PlatformCompanyTable({
  items,
  actions,
}: {
  items: PlatformCompany[];
  actions: RowActions;
}) {
  return (
    <div className="overflow-x-auto rounded-[14px] border border-[#ECE4E2] bg-white">
      <table className="w-full text-sm">
        <caption className="sr-only">Companies</caption>
        <thead className="border-b border-[#ECE4E2] text-left text-[#6B5F60]">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Company
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Plan
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Users
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Apps
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Spend tracked
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Last active
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Status
            </th>
            <th scope="col" className="px-4 py-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id} className="border-b border-[#ECE4E2] last:border-0">
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <CompanyLogo company={c} />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#20212B]">{c.name}</p>
                    <p className="truncate text-xs text-[#6B5F60]">{c.slug}</p>
                  </div>
                </div>
              </td>
              <td className="px-4 py-3">{PLAN_LABEL[c.plan]}</td>
              <td className="px-4 py-3 text-right tabular-nums">
                {c.users.toLocaleString('en-IN')}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">
                {c.apps.toLocaleString('en-IN')}
              </td>
              <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                {c.spendTrackedFormatted}
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-[#6B5F60]">{lastActive(c)}</td>
              <td className="px-4 py-3">
                <StatusPill status={c.status} />
              </td>
              <td className="px-4 py-3">
                <Actions company={c} actions={actions} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Under 768px: one card per company. */
export function PlatformCompanyCards({
  items,
  actions,
}: {
  items: PlatformCompany[];
  actions: RowActions;
}) {
  return (
    <ul aria-label="Companies" className="grid gap-3">
      {items.map((c) => (
        <li
          key={c.id}
          aria-label={c.name}
          className="rounded-[14px] border border-[#ECE4E2] bg-white p-4"
        >
          <div className="flex items-start gap-3">
            <CompanyLogo company={c} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-[#20212B]">{c.name}</p>
              <p className="truncate text-xs text-[#6B5F60]">{c.slug}</p>
            </div>
            <StatusPill status={c.status} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-[#6B5F60]">Plan</dt>
            <dd className="text-right">{PLAN_LABEL[c.plan]}</dd>
            <dt className="text-[#6B5F60]">Users · apps</dt>
            <dd className="text-right tabular-nums">
              {c.users.toLocaleString('en-IN')} · {c.apps.toLocaleString('en-IN')}
            </dd>
            <dt className="text-[#6B5F60]">Spend tracked</dt>
            <dd className="text-right tabular-nums">{c.spendTrackedFormatted}</dd>
            <dt className="text-[#6B5F60]">Last active</dt>
            <dd className="text-right">{lastActive(c)}</dd>
          </dl>
          <div className="mt-3">
            <Actions company={c} actions={actions} />
          </div>
        </li>
      ))}
    </ul>
  );
}
