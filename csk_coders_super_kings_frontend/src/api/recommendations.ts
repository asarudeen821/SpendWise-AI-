import { api } from './api';

export type IdeaType =
  'reassign' | 'downgrade' | 'consolidate' | 'cancel' | 'reduce-quantity' | 'review-renewal';
export type Confidence = 'High' | 'Medium' | 'Low';

export interface Idea {
  id: string;
  type: IdeaType;
  /** e.g. "Zoom Business" or "14 apps" */
  app: string;
  owner: { id: string; name: string } | null;
  confidence: Confidence;
  title: string;
  reason: string;
  /** Shown under "How do we know?". */
  evidence: string[];
  /** Rupees a year. */
  saving: number;
  /** The rule that found it (1 seats nobody uses … 7 renewal to review); null when a person made the idea. */
  rule: number | null;
}

export interface IdeasResponse {
  items: Idea[];
  /** Tiles: counts and money for all open ideas, not narrowed by the type filter. */
  summary: {
    total: number;
    count: number;
    byType: Record<IdeaType, { count: number; amount: number }>;
  };
}

export interface SentApproval {
  id: string;
  recommendationId: string;
  ownerName: string;
}

const TYPES: IdeaType[] = [
  'reassign',
  'downgrade',
  'consolidate',
  'cancel',
  'reduce-quantity',
  'review-renewal',
];
const emptyTiles = () =>
  Object.fromEntries(TYPES.map((t) => [t, { count: 0, amount: 0 }])) as Record<
    IdeaType,
    { count: number; amount: number }
  >;
const toType = (v: unknown): IdeaType => {
  const t = String(v ?? '')
    .toLowerCase()
    .replace(/_/g, '-');
  return (TYPES as string[]).includes(t) ? (t as IdeaType) : 'review-renewal';
};
const toConfidence = (v: unknown): Confidence => {
  const c = String(v ?? '').toLowerCase();
  return c === 'high' ? 'High' : c === 'low' ? 'Low' : 'Medium';
};

/** Row as the real API sends it: { action, yearlySaving, app: {name}, confidence: 'HIGH' }. The mock sends Idea itself. */
interface RawIdea extends Partial<Omit<Idea, 'app'>> {
  action?: string;
  yearlySaving?: number;
  app?: string | { name?: string } | null;
}
interface RawIdeas {
  items: RawIdea[];
  summary?: IdeasResponse['summary'] | { action: string; count: number; amount: number }[];
  total?: { count: number; amount: number };
}

function normalizeIdeas(raw: RawIdeas): IdeasResponse {
  const items: Idea[] = raw.items.map((r) => ({
    id: r.id ?? '',
    type: toType(r.type ?? r.action),
    app: typeof r.app === 'string' ? r.app : (r.app?.name ?? ''),
    owner: r.owner ?? null,
    confidence: toConfidence(r.confidence),
    title: r.title ?? '',
    reason: r.reason ?? '',
    evidence: r.evidence ?? [],
    saving: r.saving ?? r.yearlySaving ?? 0,
    rule: typeof r.rule === 'number' ? r.rule : null,
  }));
  if (raw.summary && !Array.isArray(raw.summary)) return { items, summary: raw.summary };
  const byType = emptyTiles();
  for (const t of raw.summary ?? [])
    byType[toType(t.action)] = { count: t.count, amount: t.amount };
  const tiles = Object.values(byType);
  return {
    items,
    summary: {
      total: raw.total?.amount ?? tiles.reduce((n, t) => n + t.amount, 0),
      count: raw.total?.count ?? tiles.reduce((n, t) => n + t.count, 0),
      byType,
    },
  };
}

export const getIdeas = async (type?: IdeaType) =>
  normalizeIdeas(
    await api<RawIdeas>(`/recommendations?status=open&limit=100${type ? `&type=${type}` : ''}`),
  );
/** The biggest open ideas, for onboarding's "Here's what we found". */
export const getTopIdeas = async (limit = 3) =>
  normalizeIdeas(await api<RawIdeas>(`/recommendations?status=open&limit=${limit}`))
    .items.sort((a, b) => b.saving - a.saving)
    .slice(0, limit);
export const dismissIdea = (id: string) =>
  api<void>(`/recommendations/${id}/dismiss`, { method: 'POST' });
export const restoreIdea = (id: string) =>
  api<void>(`/recommendations/${id}/restore`, { method: 'POST' });
export const sendIdeasForApproval = (recommendationIds: string[]) =>
  api<{ approvals: SentApproval[] }>('/approvals', { method: 'POST', body: { recommendationIds } });
