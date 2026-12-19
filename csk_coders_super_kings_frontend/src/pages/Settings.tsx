import { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Settings2 } from 'lucide-react';
import { useBlocker, useOutletContext, useSearchParams } from 'react-router-dom';
import type { Membership } from '@/api/auth';
import { ApprovalChainTab } from '@/components/settings/ApprovalChainTab';
import { AuditLogTab } from '@/components/settings/AuditLogTab';
import { DangerZoneTab } from '@/components/settings/DangerZoneTab';
import { DepartmentsTab } from '@/components/settings/DepartmentsTab';
import { GeneralTab } from '@/components/settings/GeneralTab';
import { MembersTab } from '@/components/settings/MembersTab';
import { NotificationsTab } from '@/components/settings/NotificationsTab';
import { ConfirmDialog } from '@/components/profile/ConfirmDialog';
import { SettingsTabs } from '@/components/settings/SettingsTabs';
import { useLiveAccess } from '@/hooks/useCompanySettings';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import '@/styles/settings.css';
import { ROLE_LABEL } from '@/lib/roles';
import {
  canEditSettings,
  panelId,
  resolveAuditFilter,
  resolveTab,
  tabId,
  tabsFor,
  type AuditFilterKey,
  type SettingsTab,
} from '@/lib/settings';

/**
 * /m/:merchantSlug/settings?tab=…: company settings. Owners and admins see and change every tab;
 * finance also reads the audit log; everyone else reads General. The open tab (and the audit
 * filter, ?type=) live in the URL, so links and the Back button work.
 */
export default function Settings() {
  const company = useOutletContext<Membership>();
  const [params, setParams] = useSearchParams();
  const role = company.role;
  const tabs = tabsFor(role);
  const tabParam = params.get('tab');
  const tab = resolveTab(tabParam, role);
  const auditFilter = resolveAuditFilter(params.get('type')).key;
  const canEdit = canEditSettings(role);

  useDocumentTitle(`Settings · ${company.name}`);
  // Someone may change your role or remove the company while this page is open
  useLiveAccess(company);

  // Unsaved changes on General: ask before switching tab or leaving the page
  const [generalDirty, setGeneralDirty] = useState(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      generalDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );

  // An unknown tab, or one this role can't see (e.g. after a role change): show General instead
  useEffect(() => {
    if (tabParam !== null && tabParam !== tab) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', tab);
          next.delete('type');
          return next;
        },
        { replace: true },
      );
    }
  }, [tabParam, tab, setParams]);

  const openTab = (key: SettingsTab) => {
    if (key === tab) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', key);
      next.delete('type'); // the audit filter belongs to the audit tab only
      return next;
    });
  };

  const setAuditFilter = (key: AuditFilterKey) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key === 'all') next.delete('type');
        else next.set('type', key);
        return next;
      },
      { replace: true },
    );

  return (
    // sw-settings: glass look for this page only (styles/settings.css); same elements and order
    <MotionConfig reducedMotion="user">
      <div className="sw-settings relative isolate grid gap-5">
        <div aria-hidden="true" className="sw-set-mesh">
          <i />
          <i />
          <i />
        </div>
        <header className="sw-set-hero">
          <span aria-hidden="true" className="sw-set-icon">
            <span className="sw-set-icon-ring" />
            <span className="sw-set-icon-tile">
              <Settings2 />
            </span>
          </span>
          <div className="min-w-0">
            <h1 className="sw-title font-heading text-[26px] font-semibold leading-tight">
              Company settings
            </h1>
            <p className="mt-1 text-muted-foreground">
              {canEdit
                ? `Settings for ${company.name}. They apply to everyone in the company.`
                : `Settings for ${company.name}. You're ${articleFor(ROLE_LABEL[role])} ${ROLE_LABEL[role]}, so you can view these but not change them.`}
            </p>
          </div>
        </header>

        {tabs.length > 1 && <SettingsTabs tabs={tabs} active={tab} onChange={openTab} />}

        <div
          role={tabs.length > 1 ? 'tabpanel' : undefined}
          id={panelId(tab)}
          aria-labelledby={tabs.length > 1 ? tabId(tab) : undefined}
          tabIndex={tabs.length > 1 ? 0 : undefined}
          className="min-w-0 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {/* Keyed by company, so switching company never shows the last one's form.
            sw-set-enter: the opened tab fades and rises in (CSS only, replays per tab) */}
          <div key={tab} className="sw-set-enter">
            <TabContent
              key={`${company.companyId}:${tab}`}
              tab={tab}
              company={company}
              canEdit={canEdit}
              auditFilter={auditFilter}
              onAuditFilterChange={setAuditFilter}
              onGeneralDirtyChange={setGeneralDirty}
            />
          </div>
        </div>

        <ConfirmDialog
          open={blocker.state === 'blocked'}
          onOpenChange={(open) => {
            if (!open && blocker.state === 'blocked') blocker.reset();
          }}
          title="Leave without saving?"
          description="Your changes on General aren't saved yet. If you leave now, they're lost."
          confirmLabel="Leave without saving"
          busyLabel="Leaving…"
          busy={false}
          danger
          onConfirm={() => {
            if (blocker.state === 'blocked') blocker.proceed();
          }}
        />
      </div>
    </MotionConfig>
  );
}

const articleFor = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

interface TabContentProps {
  tab: SettingsTab;
  company: Membership;
  canEdit: boolean;
  auditFilter: AuditFilterKey;
  onAuditFilterChange: (key: AuditFilterKey) => void;
  onGeneralDirtyChange: (dirty: boolean) => void;
}

function TabContent({
  tab,
  company,
  canEdit,
  auditFilter,
  onAuditFilterChange,
  onGeneralDirtyChange,
}: TabContentProps) {
  const { companyId, name } = company;
  switch (tab) {
    case 'general':
      return (
        <GeneralTab companyId={companyId} canEdit={canEdit} onDirtyChange={onGeneralDirtyChange} />
      );
    case 'members':
      return <MembersTab companyId={companyId} companyName={name} viewerRole={company.role} />;
    case 'departments':
      return <DepartmentsTab companyId={companyId} />;
    case 'approvals':
      return <ApprovalChainTab companyId={companyId} />;
    case 'notifications':
      return <NotificationsTab companyId={companyId} />;
    case 'audit':
      return (
        <AuditLogTab
          companyId={companyId}
          companyName={name}
          filter={auditFilter}
          onFilterChange={onAuditFilterChange}
        />
      );
    case 'danger':
      return <DangerZoneTab companyId={companyId} companyName={name} />;
  }
}
