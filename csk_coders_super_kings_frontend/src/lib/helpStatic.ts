/*
 * The parts of the Help screen that are not articles. Articles (guides, FAQs, glossary) come
 * from GET /api/help/articles; these are fixed facts about the app and the support team.
 */
import { env } from './env';

export interface HelpShortcut {
  id: string;
  action: string;
  keys: string[];
}

/** Searches offered under the help search box. Each one matches the shipped articles. */
export const POPULAR_HELP_SEARCHES = ['notice date', 'seat counts', 'approve'] as const;

/** Shortcuts on the Help screen (Ctrl K focuses the help search here). */
export const HELP_SHORTCUTS: HelpShortcut[] = [
  { id: 'sc-search', action: 'Search help', keys: ['Ctrl', 'K'] },
  { id: 'sc-overview', action: 'Go to Overview', keys: ['G', 'O'] },
  { id: 'sc-approvals', action: 'Go to Approvals', keys: ['G', 'A'] },
  { id: 'sc-close', action: 'Close a window', keys: ['Esc'] },
];

export const SUPPORT_CONTACT = {
  email: env.supportEmail,
  phone: '+91 80 4568 2190',
  hours: 'Mon–Fri, 9 am–7 pm IST',
  /** How fast a person replies to a ticket. */
  replyTime: 'We reply within 1 working day, usually much faster.',
  statusPageUrl: env.statusPageUrl,
  statusPageLabel: 'View system status page',
} as const;
