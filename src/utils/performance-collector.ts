import type { Page } from 'playwright';
import type {
  ExperienceGrade,
  GradedMetric,
  PerformanceMetrics,
  HttpPerformanceMetrics,
  CliPerformanceMetrics,
} from '../types.js';

// ── Types ────────────────────────────────────────────────────────────────────

interface Threshold {
  /** Upper bound (exclusive). Values strictly below this bound receive the grade. */
  below: number;
  grade: ExperienceGrade;
}

// Shape written into window.__fcMetrics by the injected PerformanceObserver
interface FcMetrics {
  fcp?: number;
  lcp?: number;
  cls?: number;
}

// Subset of performance.timing we read in the browser
interface PerformanceTiming {
  navigationStart: number;
  responseStart: number;
  domContentLoadedEventEnd: number;
  loadEventEnd: number;
}

// ── Generic grading ──────────────────────────────────────────────────────────

/**
 * Grades `value` against an ordered list of thresholds.
 * Each threshold says "if value < below, the grade is X".
 * The thresholds must be ordered from tightest (best) to loosest (worst).
 * Any value that exceeds every threshold receives the final (worst) grade.
 */
export function gradeValue(value: number, thresholds: Threshold[]): ExperienceGrade {
  for (const t of thresholds) {
    if (value < t.below) return t.grade;
  }
  return thresholds[thresholds.length - 1]?.grade ?? 'critical';
}

// ── Threshold tables ─────────────────────────────────────────────────────────

const TTFB_THRESHOLDS: Threshold[] = [
  { below: 200,  grade: 'excellent'  },
  { below: 500,  grade: 'good'       },
  { below: 1000, grade: 'acceptable' },
  { below: 2000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const FCP_THRESHOLDS: Threshold[] = [
  { below: 1000, grade: 'excellent'  },
  { below: 1800, grade: 'good'       },
  { below: 3000, grade: 'acceptable' },
  { below: 5000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const LCP_THRESHOLDS: Threshold[] = [
  { below: 2500,  grade: 'excellent'  },
  { below: 4000,  grade: 'good'       },
  { below: 6000,  grade: 'acceptable' },
  { below: 10000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const CLS_THRESHOLDS: Threshold[] = [
  { below: 0.1,  grade: 'excellent'  },
  { below: 0.25, grade: 'good'       },
  { below: 0.5,  grade: 'acceptable' },
  { below: 1.0,  grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const HTTP_RESPONSE_THRESHOLDS: Threshold[] = [
  { below: 100,  grade: 'excellent'  },
  { below: 300,  grade: 'good'       },
  { below: 1000, grade: 'acceptable' },
  { below: 3000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const HTTP_PAYLOAD_THRESHOLDS: Threshold[] = [
  { below: 50_000,   grade: 'excellent'  },  // <50 KB
  { below: 200_000,  grade: 'good'       },  // <200 KB
  { below: 1_000_000, grade: 'acceptable' }, // <1 MB
  { below: 5_000_000, grade: 'poor'       }, // <5 MB
  { below: Infinity,  grade: 'critical'   },
];

const CLI_STARTUP_THRESHOLDS: Threshold[] = [
  { below: 100,  grade: 'excellent'  },
  { below: 500,  grade: 'good'       },
  { below: 1000, grade: 'acceptable' },
  { below: 3000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

const CLI_TOTAL_THRESHOLDS: Threshold[] = [
  { below: 1000,  grade: 'excellent'  },
  { below: 5000,  grade: 'good'       },
  { below: 15000, grade: 'acceptable' },
  { below: 30000, grade: 'poor'       },
  { below: Infinity, grade: 'critical' },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

const GRADE_ORDER: ExperienceGrade[] = [
  'excellent',
  'good',
  'acceptable',
  'poor',
  'critical',
];

/** Returns the worst (highest index in GRADE_ORDER) among the supplied grades. */
function worstGrade(...grades: ExperienceGrade[]): ExperienceGrade {
  let worst = 0;
  for (const g of grades) {
    const idx = GRADE_ORDER.indexOf(g);
    if (idx > worst) worst = idx;
  }
  return GRADE_ORDER[worst];
}

/** Returns the best (lowest index in GRADE_ORDER) among the supplied grades. */
function bestGrade(...grades: ExperienceGrade[]): ExperienceGrade {
  let best = GRADE_ORDER.length - 1;
  for (const g of grades) {
    const idx = GRADE_ORDER.indexOf(g);
    if (idx < best) best = idx;
  }
  return GRADE_ORDER[best];
}

function makeGraded(
  name: string,
  value: number,
  unit: string,
  grade: ExperienceGrade,
  explanation: string,
): GradedMetric {
  return { name, value, unit, grade, explanation };
}

// ── Web Vitals ───────────────────────────────────────────────────────────────

/**
 * Injects PerformanceObserver listeners into the page BEFORE navigation.
 * Results are stored on `window.__fcMetrics` and are safe to read after load.
 */
export async function injectPerformanceObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>)['__fcMetrics'] = {
      fcp: undefined,
      lcp: undefined,
      cls: 0,
    } satisfies FcMetrics;

    const metrics = (window as unknown as Record<string, FcMetrics>)['__fcMetrics'];

    // FCP — first-contentful-paint
    try {
      const fcpObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-contentful-paint') {
            metrics.fcp = entry.startTime;
            fcpObserver.disconnect();
          }
        }
      });
      fcpObserver.observe({ type: 'paint', buffered: true });
    } catch {
      // PerformanceObserver not available in this context — skip silently
    }

    // LCP — largest-contentful-paint
    try {
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        // Always keep the last entry; LCP is updated until the user interacts
        const last = entries[entries.length - 1];
        if (last) metrics.lcp = last.startTime;
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // not supported
    }

    // CLS — layout-shift (cumulative)
    try {
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
          // Only count shifts that aren't the result of user input
          if (!shift.hadRecentInput) {
            metrics.cls = (metrics.cls ?? 0) + shift.value;
          }
        }
      });
      clsObserver.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // not supported
    }
  });
}

/**
 * Reads `window.__fcMetrics` and `performance.timing` after page load and
 * returns a fully graded `PerformanceMetrics` object.
 */
export async function collectWebVitals(page: Page): Promise<PerformanceMetrics> {
  const raw = await page.evaluate(() => {
    const timing = performance.timing as unknown as PerformanceTiming;
    const nav = timing.navigationStart;

    const metrics = (window as unknown as Record<string, FcMetrics>)['__fcMetrics'] ?? {};

    return {
      ttfb:             timing.responseStart - nav,
      fcp:              metrics.fcp ?? 0,
      lcp:              metrics.lcp ?? 0,
      cls:              metrics.cls ?? 0,
      domContentLoaded: timing.domContentLoadedEventEnd - nav,
      fullLoad:         timing.loadEventEnd - nav,
    };
  });

  const ttfbGrade = gradeValue(raw.ttfb, TTFB_THRESHOLDS);
  const fcpGrade  = gradeValue(raw.fcp,  FCP_THRESHOLDS);
  const lcpGrade  = gradeValue(raw.lcp,  LCP_THRESHOLDS);
  const clsGrade  = gradeValue(raw.cls,  CLS_THRESHOLDS);

  const graded: GradedMetric[] = [
    makeGraded('TTFB', raw.ttfb, 'ms', ttfbGrade,
      `Time to First Byte: ${raw.ttfb.toFixed(0)}ms — server response speed`),
    makeGraded('FCP', raw.fcp, 'ms', fcpGrade,
      `First Contentful Paint: ${raw.fcp.toFixed(0)}ms — first visible content`),
    makeGraded('LCP', raw.lcp, 'ms', lcpGrade,
      `Largest Contentful Paint: ${raw.lcp.toFixed(0)}ms — main content ready`),
    makeGraded('CLS', raw.cls, 'score', clsGrade,
      `Cumulative Layout Shift: ${raw.cls.toFixed(3)} — visual stability`),
  ];

  // perceivedSpeed: driven by the user-visible paint metrics (FCP + LCP)
  const perceivedSpeed = worstGrade(fcpGrade, lcpGrade);

  // responsiveness: driven by server + document-ready timing (TTFB + DCL)
  const dclGrade      = gradeValue(raw.domContentLoaded, FCP_THRESHOLDS); // reuse FCP scale
  const responsiveness = worstGrade(ttfbGrade, dclGrade);

  return {
    ttfb:             raw.ttfb,
    fcp:              raw.fcp,
    lcp:              raw.lcp,
    cls:              raw.cls,
    domContentLoaded: raw.domContentLoaded,
    fullLoad:         raw.fullLoad,
    perceivedSpeed,
    responsiveness,
    graded,
  };
}

// ── HTTP performance ──────────────────────────────────────────────────────────

/**
 * Grades HTTP response characteristics and returns an `HttpPerformanceMetrics`
 * object. `expectedTime` is reserved for future budget-based grading.
 */
export function gradeHttpPerformance(
  responseTime: number,
  ttfb: number,
  payloadSize: number,
  compressionUsed: boolean,
  _expectedTime?: number,
): HttpPerformanceMetrics {
  const responseGrade = gradeValue(responseTime, HTTP_RESPONSE_THRESHOLDS);
  const ttfbGrade     = gradeValue(ttfb,         TTFB_THRESHOLDS);
  const payloadGrade  = gradeValue(payloadSize,   HTTP_PAYLOAD_THRESHOLDS);

  const graded: GradedMetric[] = [
    makeGraded('Response Time', responseTime, 'ms', responseGrade,
      `Total response time: ${responseTime}ms`),
    makeGraded('TTFB', ttfb, 'ms', ttfbGrade,
      `Time to first byte: ${ttfb}ms`),
    makeGraded('Payload Size', payloadSize, 'bytes', payloadGrade,
      `Response body size: ${(payloadSize / 1024).toFixed(1)} KB${compressionUsed ? ' (compressed)' : ''}`),
  ];

  // Overall grade: worst of the three measured dimensions.
  // Compression bonus: if the payload is large but compression is on, soften by one level.
  let grade = worstGrade(responseGrade, ttfbGrade, payloadGrade);
  if (compressionUsed && grade === 'poor') grade = 'acceptable';

  return {
    responseTime,
    ttfb,
    payloadSize,
    compressionUsed,
    grade,
    graded,
  };
}

// ── CLI performance ───────────────────────────────────────────────────────────

/**
 * Grades CLI startup and total execution times and returns a
 * `CliPerformanceMetrics` object.
 */
export function gradeCliPerformance(
  startupTime: number,
  totalTime: number,
  outputVolume: number,
  hasProgress: boolean,
): CliPerformanceMetrics {
  const startupGrade = gradeValue(startupTime, CLI_STARTUP_THRESHOLDS);
  const totalGrade   = gradeValue(totalTime,   CLI_TOTAL_THRESHOLDS);

  const graded: GradedMetric[] = [
    makeGraded('Startup Time', startupTime, 'ms', startupGrade,
      `Time until CLI began producing output: ${startupTime}ms`),
    makeGraded('Total Time', totalTime, 'ms', totalGrade,
      `Full command execution time: ${totalTime}ms`),
    makeGraded('Output Volume', outputVolume, 'bytes', 'good',
      `Total bytes written to stdout/stderr: ${(outputVolume / 1024).toFixed(1)} KB`),
  ];

  // Overall grade: worst of startup + total.
  // Progress-feedback bonus: a slow-but-communicating CLI is less painful.
  let grade = worstGrade(startupGrade, totalGrade);
  if (hasProgress && grade === 'poor') grade = 'acceptable';

  return {
    startupTime,
    totalTime,
    outputVolume,
    progressFeedback: hasProgress,
    grade,
    graded,
  };
}
