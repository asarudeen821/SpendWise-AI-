export const NOTIFICATION_CATEGORIES = ['APPROVAL', 'RENEWAL', 'SAVING', 'SYSTEM', 'EXECUTION', 'SECURITY'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** The category a notification type belongs to, from its prefix ("renewal.reminder" -> RENEWAL). Anything else is SYSTEM. */
export function categoryOf(type: string): NotificationCategory {
  const prefix = type.split('.')[0] ?? '';
  switch (prefix) {
    case 'approval': return 'APPROVAL';
    case 'renewal':
    case 'contract': return 'RENEWAL';
    case 'saving':
    case 'recommendation':
    case 'application': return 'SAVING';
    case 'execution': return 'EXECUTION';
    case 'auth':
    case 'security': return 'SECURITY';
    default: return 'SYSTEM';
  }
}
