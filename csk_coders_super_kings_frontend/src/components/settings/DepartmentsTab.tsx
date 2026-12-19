import { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { Department, DepartmentInput } from '@/api/settings';
import { EmptyState } from '@/components/common/EmptyState';
import { InlineError } from '@/components/common/InlineError';
import { ProfileSection as SettingsSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  settingsErrorText,
  useCreateDepartment,
  useDeleteDepartment,
  useDepartments,
  useMembers,
  useUpdateDepartment,
} from '@/hooks/useCompanySettings';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { formatINR } from '@/lib/formatINR';
import { DepartmentDialog } from './DepartmentDialog';

const toInput = (d: Department): DepartmentInput => ({
  name: d.name,
  costCentre: d.costCentre,
  headId: d.headId,
});

/** Departments with their cost centre, head, head count and yearly spend. */
export function DepartmentsTab({ companyId }: { companyId: string }) {
  const departments = useDepartments(companyId);
  const members = useMembers(companyId);
  const create = useCreateDepartment(companyId);
  const update = useUpdateDepartment(companyId);
  const remove = useDeleteDepartment(companyId);
  const desktop = useIsDesktop();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);

  const list = departments.data ?? [];
  const heads = (members.data ?? []).filter((m) => m.status === 'ACTIVE');
  const totalSpend = list.reduce((sum, d) => sum + d.yearlySpendInr, 0);

  const openAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (d: Department) => {
    setEditing(d);
    setDialogOpen(true);
  };

  const save = async (input: DepartmentInput) => {
    if (editing) {
      const before = toInput(editing);
      const saved = await update.mutateAsync({ id: editing.id, body: input });
      setDialogOpen(false);
      toast.success(`${saved.name} saved`, {
        action: {
          label: 'Undo',
          onClick: () =>
            update.mutate(
              { id: saved.id, body: before },
              {
                onSuccess: () => toast.success('Changes undone'),
                onError: (error) =>
                  toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
              },
            ),
        },
      });
      return;
    }
    const added = await create.mutateAsync(input);
    setDialogOpen(false);
    toast.success(`${added.name} added`, {
      action: {
        label: 'Undo',
        onClick: () =>
          remove.mutate(added.id, {
            onSuccess: () => toast.success(`${added.name} removed`),
            onError: (error) =>
              toast.error(settingsErrorText(error, "We couldn't undo that. Try again.")),
          }),
      },
    });
  };

  return (
    <SettingsSection
      title="Departments & cost centres"
      description={
        list.length > 0
          ? `${list.length} ${list.length === 1 ? 'department' : 'departments'} · ${formatINR(totalSpend)} a year in all`
          : 'Group spend by department, and send each one to its cost centre.'
      }
      actions={
        departments.data && list.length > 0 ? (
          <Button type="button" onClick={openAdd}>
            <Plus aria-hidden="true" />
            Add department
          </Button>
        ) : undefined
      }
    >
      {departments.isPending ? (
        <DepartmentsSkeleton />
      ) : !departments.data ? (
        <InlineError
          message="We couldn't load your departments."
          onRetry={() => void departments.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          title="No departments yet"
          body="Add your first department to see spend by team and send costs to the right cost centre."
          action={
            <Button type="button" onClick={openAdd}>
              <Plus aria-hidden="true" />
              Add department
            </Button>
          }
        />
      ) : desktop ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Departments and cost centres</caption>
            <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Department
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Cost centre
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Head
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">
                  People
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">
                  Yearly spend
                </th>
                <th scope="col" className="py-2 font-semibold">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id} className="border-b border-border last:border-0">
                  <th scope="row" className="py-3 pr-3 font-semibold">
                    {d.name}
                  </th>
                  <td className="py-3 pr-3 font-mono text-xs">{d.costCentre}</td>
                  <td className="py-3 pr-3">
                    {d.headName ?? <span className="text-muted-foreground">No head yet</span>}
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums">{d.people}</td>
                  <td className="py-3 pr-3 text-right tabular-nums">
                    {formatINR(d.yearlySpendInr)}
                  </td>
                  <td className="py-3 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEdit(d)}
                      aria-label={`Edit ${d.name}`}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3" aria-label="Departments and cost centres">
          {list.map((d) => (
            <li key={d.id} className="grid gap-3 rounded-card border border-border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{d.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{d.costCentre}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEdit(d)}
                  aria-label={`Edit ${d.name}`}
                >
                  Edit
                </Button>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Head</dt>
                  <dd className="truncate">{d.headName ?? 'No head yet'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">People</dt>
                  <dd className="tabular-nums">{d.people}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Yearly spend</dt>
                  <dd className="tabular-nums">{formatINR(d.yearlySpendInr)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}

      <DepartmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        departments={list}
        heads={heads}
        busy={create.isPending || update.isPending}
        onSave={save}
      />
    </SettingsSection>
  );
}

function DepartmentsSkeleton() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-4" aria-hidden="true">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="ml-auto h-4 w-20" />
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading departments
      </span>
    </div>
  );
}
