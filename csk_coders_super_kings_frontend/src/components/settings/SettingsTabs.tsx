import { useRef, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import {
  Bell,
  Building2,
  History,
  Network,
  TriangleAlert,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { tabId, panelId, type SettingsTab } from '@/lib/settings';
import { cn } from '@/lib/utils';

/** A small picture per tab (decorative: the label names the tab) */
const TAB_ICON: Record<SettingsTab, LucideIcon> = {
  general: Building2,
  members: Users,
  departments: Network,
  approvals: Workflow,
  notifications: Bell,
  audit: History,
  danger: TriangleAlert,
};

interface SettingsTabsProps {
  tabs: readonly { key: SettingsTab; label: string }[];
  active: SettingsTab;
  onChange: (tab: SettingsTab) => void;
}

/**
 * The settings tabs (WAI-ARIA tabs): Tab moves into the row, arrow keys / Home / End pick a tab.
 * On narrow screens the row scrolls sideways and the picked tab is scrolled into view.
 */
export function SettingsTabs({ tabs, active, onChange }: SettingsTabsProps) {
  const refs = useRef(new Map<SettingsTab, HTMLButtonElement>());

  const pick = (key: SettingsTab) => {
    onChange(key);
    const el = refs.current.get(key);
    el?.focus();
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = tabs.findIndex((t) => t.key === active);
    const next = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pick(tabs[next]!.key);
  };

  return (
    <div
      role="tablist"
      aria-label="Company settings"
      className="sw-set-tabs -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-1.5"
    >
      {tabs.map((tab) => {
        const selected = tab.key === active;
        const Icon = TAB_ICON[tab.key];
        return (
          <button
            key={tab.key}
            ref={(el) => {
              if (el) refs.current.set(tab.key, el);
              else refs.current.delete(tab.key);
            }}
            id={tabId(tab.key)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(tab.key)}
            tabIndex={selected ? 0 : -1}
            onClick={() => pick(tab.key)}
            onKeyDown={onKeyDown}
            className={cn(
              // Animated tabs: a glowing pill slides to the chosen tab (styles/settings.css)
              'sw-set-tab relative isolate inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              selected ? 'text-white' : 'text-foreground',
              tab.key === 'danger' && !selected && 'text-danger',
              tab.key === 'danger' && 'sw-set-tab--danger',
            )}
          >
            {selected && (
              <motion.span
                aria-hidden="true"
                layoutId="sw-set-pill"
                className={cn('sw-set-pill', tab.key === 'danger' && 'sw-set-pill--danger')}
                transition={{ type: 'spring', bounce: 0.22, duration: 0.55 }}
              />
            )}
            <Icon aria-hidden="true" className="sw-set-tab-icon size-4 shrink-0" />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
