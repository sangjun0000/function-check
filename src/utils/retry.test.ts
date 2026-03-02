import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { withRetry } from './retry.js';

describe('withRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns result immediately on first success when shouldRetry returns false', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const result = await withRetry(fn, { retries: 3, delay: 100, shouldRetry: () => false });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries until shouldRetry returns false', async () => {
    const fn = vi.fn()
      .mockResolvedValueOnce('fail')
      .mockResolvedValueOnce('fail')
      .mockResolvedValue('ok');

    const promise = withRetry(fn, {
      retries: 3,
      delay: 100,
      shouldRetry: (r) => r === 'fail',
    });

    // Advance timers for each retry backoff: attempt 1 waits 100ms, attempt 2 waits 200ms
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(200);

    const result = await promise;
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('returns last result after exhausting all retries', async () => {
    const fn = vi.fn().mockResolvedValue('still-failing');

    const promise = withRetry(fn, {
      retries: 2,
      delay: 50,
      shouldRetry: () => true,
    });

    await vi.advanceTimersByTimeAsync(50);   // retry 1: 50ms
    await vi.advanceTimersByTimeAsync(100);  // retry 2: 100ms (exponential backoff)

    const result = await promise;
    expect(result).toBe('still-failing');
    expect(fn).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it('does not retry when retries=0', async () => {
    const fn = vi.fn().mockResolvedValue('result');
    const result = await withRetry(fn, { retries: 0, delay: 100, shouldRetry: () => true });
    expect(result).toBe('result');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('returns result immediately when no shouldRetry provided', async () => {
    const fn = vi.fn().mockResolvedValue('value');
    const result = await withRetry(fn, { retries: 3, delay: 100 });
    expect(result).toBe('value');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('applies exponential backoff: second retry waits 2x delay', async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockResolvedValue('fail');

    vi.spyOn(global, 'setTimeout').mockImplementation((cb, ms) => {
      delays.push(ms as number);
      (cb as () => void)();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    });

    await withRetry(fn, { retries: 3, delay: 100, shouldRetry: () => true });

    // Delays should follow exponential backoff: 100, 200, 400
    expect(delays[0]).toBe(100);
    expect(delays[1]).toBe(200);
    expect(delays[2]).toBe(400);
  });

  it('stops retrying when maxTotalMs would be exceeded', async () => {
    const fn = vi.fn().mockResolvedValue('fail');

    // delay=1000 with maxTotalMs=500 — first retry backoff would be 1000ms, exceeds budget
    const promise = withRetry(fn, {
      retries: 3,
      delay: 1000,
      maxTotalMs: 500,
      shouldRetry: () => true,
    });

    // Don't advance timers — the backoff check should abort before waiting
    const result = await promise;
    expect(result).toBe('fail');
    // Should have only run once (first attempt) since the wait would exceed maxTotalMs
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
