import { normaliseVendorName } from '../../models/Vendor';

/**
 * Known apps: how they show up on card statements, expense claims and sign-in logs.
 * Discovery matches raw names against `aliases` and `domains`; anything unknown stays unmatched.
 */
export interface DictionaryEntry {
  name: string;
  category: string;
  /** Lowercase words as they appear on statements and sign-in logs (after cleaning). */
  aliases: string[];
  domains: string[];
  /** An approved app that does the same job (matched by name in this company). */
  overlapsWith?: string;
  /** How the overlap reads on screen, e.g. "Adobe Express in Creative Cloud". */
  overlapLabel?: string;
  /** Short name for the "Move to …" button when the alternative's name is long. */
  moveTo?: string;
  /** Plain-English risk shown in "What to do" when there's no overlap. */
  note?: string;
}

export const DICTIONARY: DictionaryEntry[] = [
  // Shadow IT seen in the demo companies
  { name: 'Notion', category: 'Notes', aliases: ['notion', 'notion labs', 'notion so'], domains: ['notion.so'], overlapsWith: 'Confluence' },
  {
    name: 'Canva Pro', category: 'Design', aliases: ['canva', 'canva pro', 'canva pty'], domains: ['canva.com'],
    overlapsWith: 'Creative Cloud for teams', overlapLabel: 'Adobe Express in Creative Cloud', moveTo: 'Adobe',
  },
  { name: 'Grammarly Business', category: 'Writing', aliases: ['grammarly', 'grammarly business', 'grammarly premium'], domains: ['grammarly.com'] },
  {
    name: 'Loom', category: 'Video', aliases: ['loom', 'loom video'], domains: ['loom.com'],
    note: 'Work videos stored in personal accounts.',
  },
  { name: 'Calendly', category: 'Scheduling', aliases: ['calendly'], domains: ['calendly.com'] },
  { name: 'ChatGPT Plus', category: 'AI assistant', aliases: ['openai', 'openai chatgpt', 'chatgpt', 'chatgpt plus', 'chatgpt subscr'], domains: ['chatgpt.com', 'openai.com'] },
  { name: 'Otter.ai', category: 'Meetings', aliases: ['otter', 'otter ai', 'otterai'], domains: ['otter.ai'] },
  { name: 'Trello', category: 'Project management', aliases: ['trello'], domains: ['trello.com'], overlapsWith: 'Jira' },
  { name: 'Dropbox Personal', category: 'Storage', aliases: ['dropbox plus', 'dropbox personal'], domains: [], overlapsWith: 'Box' },
  { name: 'WeTransfer Pro', category: 'Storage', aliases: ['wetransfer', 'wetransfer pro'], domains: ['wetransfer.com'] },
  { name: 'Zapier', category: 'Automation', aliases: ['zapier'], domains: ['zapier.com'] },
  { name: 'Typeform', category: 'Forms', aliases: ['typeform'], domains: ['typeform.com'] },
  { name: 'SurveyMonkey', category: 'Forms', aliases: ['surveymonkey', 'momentive'], domains: ['surveymonkey.com'] },
  { name: 'Mailchimp', category: 'Marketing', aliases: ['mailchimp', 'intuit mailchimp'], domains: ['mailchimp.com'] },
  { name: 'Webflow', category: 'Website', aliases: ['webflow'], domains: ['webflow.com'] },
  { name: 'Midjourney', category: 'AI images', aliases: ['midjourney'], domains: ['midjourney.com'] },

  // Approved tools the demo company buys (so sign-ins and card lines for them match too)
  { name: 'Microsoft 365 E3', category: 'Productivity', aliases: ['microsoft 365', 'office 365', 'microsoft 365 e3', 'msft'], domains: ['office.com', 'microsoft.com'] },
  { name: 'Teams Premium', category: 'Collaboration', aliases: ['teams premium'], domains: [] },
  { name: 'Sales Cloud', category: 'CRM', aliases: ['salesforce', 'sales cloud', 'salesforce sales cloud'], domains: ['salesforce.com'] },
  { name: 'Jira', category: 'Engineering', aliases: ['jira', 'atlassian jira'], domains: ['atlassian.net'] },
  { name: 'Confluence', category: 'Engineering', aliases: ['confluence', 'atlassian confluence'], domains: [] },
  { name: 'Creative Cloud for teams', category: 'Design', aliases: ['adobe', 'adobe creative cloud', 'creative cloud'], domains: ['adobe.com'] },
  { name: 'Figma Organization', category: 'Design', aliases: ['figma'], domains: ['figma.com'] },
  { name: 'Zoom Business', category: 'Collaboration', aliases: ['zoom', 'zoom us', 'zoom video'], domains: ['zoom.us'] },
  { name: 'Miro Business', category: 'Collaboration', aliases: ['miro', 'realtimeboard'], domains: ['miro.com'] },
  { name: 'DocuSign Business', category: 'Operations', aliases: ['docusign'], domains: ['docusign.com'] },
  { name: 'Slack', category: 'Collaboration', aliases: ['slack', 'slack technologies'], domains: ['slack.com'] },
  { name: 'Google Workspace', category: 'Productivity', aliases: ['google workspace', 'gsuite', 'google gsuite'], domains: ['workspace.google.com'] },
  { name: 'HubSpot', category: 'CRM', aliases: ['hubspot'], domains: ['hubspot.com'] },
  { name: 'GitHub', category: 'Engineering', aliases: ['github'], domains: ['github.com'] },
  { name: 'GitLab', category: 'Engineering', aliases: ['gitlab'], domains: ['gitlab.com'] },
  { name: 'Asana', category: 'Project management', aliases: ['asana'], domains: ['asana.com'] },
  { name: 'Monday.com', category: 'Project management', aliases: ['monday', 'monday com'], domains: ['monday.com'], overlapsWith: 'Asana' },
  { name: 'Dropbox', category: 'Storage', aliases: ['dropbox', 'dropbox business'], domains: ['dropbox.com'] },
  { name: 'Box', category: 'Storage', aliases: ['box', 'box com'], domains: ['box.com'], overlapsWith: 'Dropbox' },
  { name: 'Okta', category: 'Security', aliases: ['okta'], domains: ['okta.com'] },
  { name: 'Datadog', category: 'Engineering', aliases: ['datadog'], domains: ['datadoghq.com'] },
  { name: 'Zendesk', category: 'Support', aliases: ['zendesk'], domains: ['zendesk.com'] },
  { name: 'Airtable', category: 'Productivity', aliases: ['airtable'], domains: ['airtable.com'] },
  { name: 'Postman', category: 'Engineering', aliases: ['postman'], domains: ['postman.com'] },
  { name: '1Password', category: 'Security', aliases: ['1password', 'agilebits'], domains: ['1password.com'] },
  { name: 'Lucid', category: 'Design', aliases: ['lucid', 'lucidchart', 'lucid software'], domains: ['lucid.app'] },
  { name: 'Webex', category: 'Collaboration', aliases: ['webex', 'cisco webex'], domains: ['webex.com'] },
];

/** Card-statement noise: "POS", "*", reference numbers, payment processors, country codes. */
const NOISE = /\b(pos|ach|upi|ecom|intl|www|com|inc|ltd|llc|pvt|private|limited|subscr(iption)?|payment|purchase|ireland|singapore|india|usa|us|in|sg|ie|ca|san francisco|dublin)\b/g;

/** "NOTION LABS INC*1234 SAN FRANCISCO" -> "notion labs" */
export function cleanRawName(raw: string): string {
  // Reference numbers follow * or # or run to 4+ digits; shorter ones are part of names ("Microsoft 365", "1Password")
  return normaliseVendorName(raw.replace(/[*#]\s*\d+/g, ' ').replace(/[*#]/g, ' ').replace(/\d{4,}/g, ' '))
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The key an application is stored under (one per app per company). */
export const appKey = (name: string) => normaliseVendorName(name);

/** "app.loom.com/share" has loom.com; "dropbox.com" does not have box.com. */
const hasDomain = (text: string, domain: string) =>
  new RegExp(`(^|[^a-z0-9-])${domain.replace(/\./g, '\\.')}($|[^a-z0-9-])`).test(text);

const byAlias = new Map<string, DictionaryEntry>();
for (const e of DICTIONARY) {
  byAlias.set(appKey(e.name), e);
  for (const a of e.aliases) byAlias.set(a, e);
}

/**
 * The dictionary entry a raw statement / sign-in name is for, or null.
 * Tries the whole cleaned name, then a domain, then each leading run of words ("notion labs xyz" -> "notion labs" -> "notion").
 */
export function matchApp(raw: string): DictionaryEntry | null {
  const lower = raw.toLowerCase();
  for (const e of DICTIONARY) if (e.domains.some((d) => hasDomain(lower, d))) return e;
  const cleaned = cleanRawName(raw);
  if (!cleaned) return null;
  const words = cleaned.split(' ');
  for (let n = words.length; n > 0; n--) {
    const hit = byAlias.get(words.slice(0, n).join(' '));
    if (hit) return hit;
  }
  return null;
}

/** Dictionary entry for an application name (for its category, overlap and note). */
export const entryFor = (name: string) => byAlias.get(appKey(name)) ?? null;
