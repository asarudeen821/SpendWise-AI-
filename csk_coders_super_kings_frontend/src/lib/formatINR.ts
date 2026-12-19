const LAKH = 1_00_000;
const CRORE = 1_00_00_000;

const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');

/**
 * Money as rupees with Indian units.
 * formatINR(4500) → "₹4,500", formatINR(2_45_000) → "₹2.45 L", formatINR(3_20_00_000) → "₹3.2 Cr"
 */
export function formatINR(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= CRORE) return `${sign}₹${trim(abs / CRORE)} Cr`;
  if (abs >= LAKH) return `${sign}₹${trim(abs / LAKH)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

/**
 * Yearly costs in a table column, as on the Applications board: always lakhs with one decimal,
 * so the column lines up. formatLakhShort(60_000) → "₹0.6 L", formatLakhShort(42_00_000) → "₹42.0 L".
 * Crores and amounts under ₹5,000 fall back to formatINR.
 */
export function formatLakhShort(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= CRORE || abs < 5_000) return formatINR(amount);
  return `${amount < 0 ? '-' : ''}₹${(abs / LAKH).toFixed(1)} L`;
}
