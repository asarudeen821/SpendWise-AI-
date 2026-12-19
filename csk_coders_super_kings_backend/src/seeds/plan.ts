// Seed numbers that tests also use, kept apart from seed.ts because that file runs the seed when imported.

/** Split an integer total into n parts proportional to weights, summing exactly to total. */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) out[order[k][1]]++;
  return out;
}

export interface SavingSpec {
  amount: number;
  status?: 'OPEN' | 'APPROVED' | 'IMPLEMENTED';
  /** Proof attached (lower invoice / credit note): IMPLEMENTED + proof = realised. */
  proof?: boolean;
}

/** A funnel that adds up to ₹38.6 L found: 24 ideas, 7 approved (₹11.1 L), ₹5.7 L avoided, ₹4.8 L realised. */
export function acmeSavings(): SavingSpec[] {
  const realised = [240_000, 150_000, 90_000].map((amount) => ({ amount, status: 'IMPLEMENTED' as const, proof: true })); // ₹4.8 L
  const avoided = [300_000, 150_000, 120_000].map((amount) => ({ amount, status: 'IMPLEMENTED' as const })); // ₹5.7 L
  const approved = [{ amount: 60_000, status: 'APPROVED' as const }]; // ₹0.6 L: approved total ₹11.1 L, 7 changes
  const open = split(2_750_000, [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]) // 17 ideas, ₹27.5 L
    .map((amount) => ({ amount }));
  return [...open.slice(0, 6), ...approved, ...realised, ...open.slice(6, 12), ...avoided, ...open.slice(12)];
}
