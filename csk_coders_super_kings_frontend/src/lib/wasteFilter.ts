import { isWasteKey, type WasteKey } from '@/api/dashboard';
import type { Idea, IdeaType } from '@/api/recommendations';

export const WASTE_LABEL: Record<WasteKey, string> = {
  unused: 'Seats nobody uses',
  'rarely-used': 'Rarely used',
  'duplicate-tools': 'Tools doing the same job',
  leavers: 'People who have left',
};

/** The recommendation-engine rule that produces each kind of waste. */
export const WASTE_RULE: Record<WasteKey, number> = {
  unused: 1,
  'rarely-used': 2,
  'duplicate-tools': 5,
  leavers: 3,
};

/** Used when an idea carries no rule: the action that rule recommends. */
export const WASTE_TYPE: Record<WasteKey, IdeaType> = {
  unused: 'reduce-quantity',
  'rarely-used': 'reassign',
  'duplicate-tools': 'consolidate',
  leavers: 'cancel',
};

/** Links made before the keys matched the API. */
const OLD_KEYS: Record<string, WasteKey> = {
  'seats-nobody-uses': 'unused',
  'same-job': 'duplicate-tools',
  'people-who-left': 'leavers',
};

/** `?waste=` → a known key, or null so an unknown one is ignored. */
export function readWaste(param: string | null): WasteKey | null {
  if (!param) return null;
  const key = param.trim().toLowerCase();
  return isWasteKey(key) ? key : (OLD_KEYS[key] ?? null);
}

const LEFT = /\b(left|leavers?|exited)\b/i;

/** Does this idea deal with that kind of waste? */
export function matchesWaste(idea: Idea, key: WasteKey): boolean {
  if (idea.rule != null) return idea.rule === WASTE_RULE[key];
  if (idea.type !== WASTE_TYPE[key]) return false;
  // Cancel ideas also cover apps nobody opens; only the ones about people who left count here
  return key !== 'leavers' || LEFT.test([idea.title, idea.reason, ...idea.evidence].join(' '));
}
