const CRORE = 1e7;
const LAKH = 1e5;

const trim = (n: number, digits: number) => Number(n.toFixed(digits)).toString();

/** 38_60_000 -> '₹38.6 L', 2_84_00_000 -> '₹2.84 Cr', 12_345 -> '₹12,345' */
export function formatInr(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const n = Math.abs(amount);
  if (n >= CRORE) return `${sign}₹${trim(n / CRORE, 2)} Cr`;
  if (n >= LAKH) return `${sign}₹${trim(n / LAKH, 1)} L`;
  return `${sign}₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** API shape for money: the number plus a display string. */
export const moneyOut = (amount: number) => ({ value: amount, formatted: formatInr(amount) });
