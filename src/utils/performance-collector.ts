import type { Page } from 'playwright';
import type { PerformanceMetrics } from '../types.js';

export async function collectPerformanceMetrics(page: Page): Promise<PerformanceMetrics> {
  const metrics = await page.evaluate((): Promise<PerformanceMetrics> => {
    return new Promise((resolve) => {
      const result: PerformanceMetrics = {
        navigationTiming: {
          domContentLoaded: 0,
          load: 0,
          ttfb: 0,
        },
        coreWebVitals: {
          lcp: null,
          cls: null,
        },
        resources: {
          count: 0,
          totalSizeBytes: 0,
        },
        longTasksCount: 0,
      };

      // Navigation Timing API
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (nav) {
        result.navigationTiming.ttfb = Math.round(nav.responseStart - nav.requestStart);
        result.navigationTiming.domContentLoaded = Math.round(nav.domContentLoadedEventEnd - nav.startTime);
        result.navigationTiming.load = Math.round(nav.loadEventEnd - nav.startTime);
      }

      // Resources
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      result.resources.count = resources.length;
      result.resources.totalSizeBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);

      // Long Tasks
      const longTaskEntries = performance.getEntriesByType('longtask');
      result.longTasksCount = longTaskEntries.length;

      // Collect LCP via PerformanceObserver if supported
      let lcpResolved = false;
      let clsValue = 0;
      let pendingObservers = 0;

      const finish = () => {
        if (pendingObservers === 0) {
          result.coreWebVitals.cls = parseFloat(clsValue.toFixed(4));
          resolve(result);
        }
      };

      // LCP
      try {
        pendingObservers++;
        const lcpObs = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          if (entries.length > 0) {
            const last = entries[entries.length - 1] as PerformanceEntry & { startTime: number };
            result.coreWebVitals.lcp = Math.round(last.startTime);
            lcpResolved = true;
          }
        });
        lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
        setTimeout(() => {
          lcpObs.disconnect();
          pendingObservers--;
          finish();
        }, 100);
      } catch {
        pendingObservers--;
      }

      // CLS
      try {
        pendingObservers++;
        const clsObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const layoutShift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
            if (!layoutShift.hadRecentInput) {
              clsValue += layoutShift.value ?? 0;
            }
          }
        });
        clsObs.observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => {
          clsObs.disconnect();
          pendingObservers--;
          if (!lcpResolved) result.coreWebVitals.lcp = null;
          finish();
        }, 100);
      } catch {
        pendingObservers--;
      }

      // If no observers were started, resolve immediately
      if (pendingObservers === 0) {
        result.coreWebVitals.cls = parseFloat(clsValue.toFixed(4));
        resolve(result);
      }
    });
  });

  return metrics;
}
