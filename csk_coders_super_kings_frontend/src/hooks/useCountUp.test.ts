import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCountUp } from './useCountUp';

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduce && query.includes('reduce'), media: query })),
  );
}

describe('useCountUp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows the final number at once with reduced motion', () => {
    mockReducedMotion(true);
    const { result } = renderHook(() => useCountUp(38_60_000));
    expect(result.current).toBe(38_60_000);
  });

  it('counts up from 0 and lands exactly on the target', async () => {
    mockReducedMotion(false);
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const { result } = renderHook(() => useCountUp(1000, 1200));
    expect(result.current).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(result.current).toBeGreaterThan(0);
    expect(result.current).toBeLessThan(1000);

    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    expect(result.current).toBe(1000);
  });
});
