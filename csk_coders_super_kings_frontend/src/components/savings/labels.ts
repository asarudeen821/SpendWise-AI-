import type { IdeaType } from '@/api/recommendations';

export const TYPE_ORDER: IdeaType[] = [
  'reassign',
  'downgrade',
  'consolidate',
  'cancel',
  'reduce-quantity',
  'review-renewal',
];

export const TYPE_LABEL: Record<IdeaType, string> = {
  reassign: 'Reassign',
  downgrade: 'Downgrade',
  consolidate: 'Consolidate',
  cancel: 'Cancel',
  'reduce-quantity': 'Reduce quantity',
  'review-renewal': 'Review renewal',
};

export const TYPE_HELP: Record<IdeaType, string> = {
  reassign: 'Give idle or rarely used seats to people who need them',
  downgrade: 'Move to a cheaper plan',
  consolidate: 'Two tools doing the same job',
  cancel: 'Stop paying for an app nobody needs',
  'reduce-quantity': 'Pay for fewer seats',
  'review-renewal': 'Renegotiate price or terms before renewal',
};

/** Pill colours from the board, one per action. */
export const TYPE_PILL: Record<IdeaType, string> = {
  reassign: 'bg-emerald-100 text-emerald-800',
  downgrade: 'bg-amber-100 text-amber-800',
  consolidate: 'bg-violet-100 text-violet-800',
  cancel: 'bg-red-100 text-red-800',
  'reduce-quantity': 'bg-slate-100 text-slate-700',
  'review-renewal': 'bg-pink-100 text-pink-800',
};

export const isIdeaType = (v: string | null): v is IdeaType => TYPE_ORDER.some((t) => t === v);
