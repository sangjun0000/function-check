import { describe, it, expect, vi } from 'vitest';
import { collectPerformanceMetrics } from './performance-collector.js';
import type { Page } from 'playwright';
import type { PerformanceMetrics } from '../types.js';

function makePage(metrics: PerformanceMetrics): Page {
  return {
    evaluate: vi.fn().mockResolvedValue(metrics),
  } as unknown as Page;
}

const baseMetrics: PerformanceMetrics = {
  navigationTiming: { domContentLoaded: 500, load: 1200, ttfb: 100 },
  coreWebVitals: { lcp: 800, cls: 0.0 },
  resources: { count: 20, totalSizeBytes: 512000 },
  longTasksCount: 0,
};

describe('collectPerformanceMetrics', () => {
  it('returns metrics from page.evaluate', async () => {
    const page = makePage(baseMetrics);
    const result = await collectPerformanceMetrics(page);
    expect(result).toEqual(baseMetrics);
  });

  it('returns navigation timing values', async () => {
    const page = makePage(baseMetrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.navigationTiming.domContentLoaded).toBe(500);
    expect(result.navigationTiming.load).toBe(1200);
    expect(result.navigationTiming.ttfb).toBe(100);
  });

  it('returns core web vitals', async () => {
    const page = makePage(baseMetrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.coreWebVitals.lcp).toBe(800);
    expect(result.coreWebVitals.cls).toBe(0.0);
  });

  it('returns null for lcp when not collected', async () => {
    const metrics: PerformanceMetrics = {
      ...baseMetrics,
      coreWebVitals: { lcp: null, cls: 0 },
    };
    const page = makePage(metrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.coreWebVitals.lcp).toBeNull();
  });

  it('returns resource count and total size', async () => {
    const page = makePage(baseMetrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.resources.count).toBe(20);
    expect(result.resources.totalSizeBytes).toBe(512000);
  });

  it('returns long task count', async () => {
    const metrics: PerformanceMetrics = { ...baseMetrics, longTasksCount: 3 };
    const page = makePage(metrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.longTasksCount).toBe(3);
  });

  it('handles zero values for all timing metrics', async () => {
    const metrics: PerformanceMetrics = {
      navigationTiming: { domContentLoaded: 0, load: 0, ttfb: 0 },
      coreWebVitals: { lcp: null, cls: null },
      resources: { count: 0, totalSizeBytes: 0 },
      longTasksCount: 0,
    };
    const page = makePage(metrics);
    const result = await collectPerformanceMetrics(page);
    expect(result.navigationTiming.ttfb).toBe(0);
    expect(result.resources.count).toBe(0);
    expect(result.longTasksCount).toBe(0);
  });

  it('calls page.evaluate once', async () => {
    const page = makePage(baseMetrics);
    await collectPerformanceMetrics(page);
    expect(vi.mocked(page.evaluate)).toHaveBeenCalledOnce();
  });
});
