import type { Idea } from '@/api/recommendations';
import { matchesWaste, readWaste } from './wasteFilter';

const idea = (over: Partial<Idea>): Idea => ({
  id: 'i1',
  type: 'cancel',
  app: 'Slack',
  owner: null,
  confidence: 'High',
  title: 'Stop Slack',
  reason: '',
  evidence: [],
  saving: 1,
  rule: null,
  ...over,
});

describe('readWaste', () => {
  it('reads the four dashboard keys and old links, and ignores anything else', () => {
    expect(readWaste('unused')).toBe('unused');
    expect(readWaste('rarely-used')).toBe('rarely-used');
    expect(readWaste('duplicate-tools')).toBe('duplicate-tools');
    expect(readWaste('LEAVERS')).toBe('leavers');
    expect(readWaste('seats-nobody-uses')).toBe('unused');
    expect(readWaste('same-job')).toBe('duplicate-tools');
    expect(readWaste('people-who-left')).toBe('leavers');
    expect(readWaste('nonsense')).toBeNull();
    expect(readWaste('')).toBeNull();
    expect(readWaste(null)).toBeNull();
  });
});

describe('matchesWaste', () => {
  it("goes by the engine's rule when the idea has one", () => {
    expect(matchesWaste(idea({ rule: 3, title: 'Anything' }), 'leavers')).toBe(true);
    expect(matchesWaste(idea({ rule: 4, title: 'Seats held by people who left' }), 'leavers')).toBe(
      false,
    );
    expect(matchesWaste(idea({ type: 'consolidate', rule: 5 }), 'duplicate-tools')).toBe(true);
    expect(matchesWaste(idea({ type: 'reassign', rule: 2 }), 'rarely-used')).toBe(true);
    expect(matchesWaste(idea({ type: 'reduce-quantity', rule: 1 }), 'unused')).toBe(true);
    expect(matchesWaste(idea({ type: 'downgrade', rule: 6 }), 'unused')).toBe(false);
  });

  it('falls back to the kind, and for leavers to what the idea says', () => {
    expect(matchesWaste(idea({ type: 'consolidate' }), 'duplicate-tools')).toBe(true);
    expect(matchesWaste(idea({ type: 'reassign' }), 'duplicate-tools')).toBe(false);
    expect(
      matchesWaste(idea({ evidence: ['HR marks 12 people as having left.'] }), 'leavers'),
    ).toBe(true);
    expect(matchesWaste(idea({ reason: 'Nobody opened it in 90 days.' }), 'leavers')).toBe(false);
    expect(matchesWaste(idea({ type: 'reassign', title: 'Leavers' }), 'leavers')).toBe(false);
  });
});
