/**
 * What each vendor API can do for us, for execution tasks. The connectors of the demo companies are
 * simulated: every one succeeds, except Zoom, which answers with error 3412 (a plan that is locked
 * until its renewal date). A real connector would replace `run` and keep the same result shape.
 */

export type ConnectorResult =
  | { ok: true }
  | { ok: false; code: string; message: string; retryable: boolean };

export interface ConnectorCapability {
  /** The name shown as "Zoom API". */
  name: string;
  /** Words (lower case) that identify the vendor in an app or idea name. */
  match: string[];
  run(task: { title: string }): Promise<ConnectorResult>;
}

const succeeds = async (): Promise<ConnectorResult> => ({ ok: true });

export const CAPABILITIES: ConnectorCapability[] = [
  { name: 'Microsoft 365', match: ['microsoft 365', 'office 365', 'm365'], run: succeeds },
  { name: 'Salesforce', match: ['salesforce'], run: succeeds },
  { name: 'Jira', match: ['jira', 'atlassian'], run: succeeds },
  { name: 'Slack', match: ['slack'], run: succeeds },
  { name: 'Adobe', match: ['adobe'], run: succeeds },
  {
    name: 'Zoom',
    match: ['zoom'],
    run: async () => ({ ok: false, code: '3412', message: PLAIN_ERRORS['3412'], retryable: false }),
  },
];

/** Vendor error codes in plain words, for the person who has to fix the task. */
export const PLAIN_ERRORS: Record<string, string> = {
  '3412':
    'Zoom refused the change: these seats sit on a plan that is locked until the renewal date. Ask Zoom to unlock it, or give the task to a person.',
};

export const plainError = (code: string | null, fallback: string | null) =>
  (code && PLAIN_ERRORS[code]) || fallback || 'The vendor could not make this change.';

/** The connector that can make a change for this app or idea, or null when a person has to do it. */
export function connectorFor(label: string | null | undefined): ConnectorCapability | null {
  const text = (label ?? '').toLowerCase();
  if (!text) return null;
  return CAPABILITIES.find((c) => c.match.some((m) => text.includes(m))) ?? null;
}

export const capabilityByName = (name: string | null) => CAPABILITIES.find((c) => c.name === name) ?? null;

/** After a failed try that may work later: wait 5, 10, 20 minutes, then give up. */
export const MAX_ATTEMPTS = 3;
export const backoffMs = (attempts: number) => 5 * 60 * 1000 * 2 ** Math.max(0, attempts - 1);
