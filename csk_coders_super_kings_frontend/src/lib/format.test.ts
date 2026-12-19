import { formatDate } from './formatDate';
import { formatINR } from './formatINR';

describe('formatINR', () => {
  it.each([
    [4500, '₹4,500'],
    [99_999, '₹99,999'],
    [2_45_000, '₹2.45 L'],
    [10_00_000, '₹10 L'],
    [3_20_00_000, '₹3.2 Cr'],
    [-1_50_000, '-₹1.5 L'],
  ])('%d → %s', (amount, expected) => {
    expect(formatINR(amount)).toBe(expected);
  });
});

describe('formatDate', () => {
  it('formats like 7 Dec 2026', () => {
    expect(formatDate('2026-12-07')).toBe('7 Dec 2026');
  });

  it('shows a dash for bad input', () => {
    expect(formatDate('nope')).toBe('—');
  });
});
