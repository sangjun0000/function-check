import { Page } from 'playwright';
import {
  ActionResult,
  ExperienceGrade,
  FrictionPoint,
  UxFlowAnalysis,
} from '../types.js';

const SLOW_THRESHOLD_HIGH = 3000;   // ms — high severity friction
const SLOW_THRESHOLD_MEDIUM = 1500; // ms — medium severity friction
const LONG_WAIT_AFTER_NAV = 2000;   // ms — medium friction after navigate

// ---------------------------------------------------------------------------
// Navigation clarity
// ---------------------------------------------------------------------------

interface NavClarityResult {
  hasNav: boolean;
  hasBreadcrumbs: boolean;
  hasAriaCurrent: boolean;
  hasAnyLinks: boolean;
  hasInteractiveElements: boolean;
}

async function checkNavigationClarity(page: Page): Promise<ExperienceGrade> {
  const result = await page.evaluate((): NavClarityResult => {
    const hasNav =
      document.querySelector('nav') !== null ||
      document.querySelector('[role="navigation"]') !== null;

    const hasBreadcrumbs =
      document.querySelector('.breadcrumb') !== null ||
      document.querySelector('[aria-label*="breadcrumb"]') !== null ||
      document.querySelector('[aria-label*="Breadcrumb"]') !== null;

    const hasAriaCurrent = document.querySelector('[aria-current]') !== null;

    const hasAnyLinks = document.querySelectorAll('a[href]').length > 0;

    const hasInteractiveElements =
      document.querySelectorAll('a, button, [role="button"], input, select').length > 0;

    return { hasNav, hasBreadcrumbs, hasAriaCurrent, hasAnyLinks, hasInteractiveElements };
  });

  if (!result.hasInteractiveElements) return 'critical';
  if (!result.hasNav && !result.hasAnyLinks) return 'poor';
  if (result.hasNav && (result.hasBreadcrumbs || result.hasAriaCurrent)) return 'excellent';
  if (result.hasNav) return 'good';
  return 'acceptable';
}

// ---------------------------------------------------------------------------
// Feedback quality
// ---------------------------------------------------------------------------

interface FeedbackResult {
  hasLoadingIndicator: boolean;
  hasSpinner: boolean;
  hasAriaBusy: boolean;
  hasProgressBar: boolean;
  hasStatusRole: boolean;
  hasAlertRole: boolean;
}

async function checkFeedbackQuality(page: Page): Promise<ExperienceGrade> {
  const result = await page.evaluate((): FeedbackResult => {
    const hasLoadingIndicator =
      document.querySelector('.loading') !== null ||
      document.querySelector('[class*="loading"]') !== null;

    const hasSpinner =
      document.querySelector('.spinner') !== null ||
      document.querySelector('[class*="spinner"]') !== null;

    const hasAriaBusy = document.querySelector('[aria-busy]') !== null;

    const hasProgressBar = document.querySelector('[role="progressbar"]') !== null;

    const hasStatusRole = document.querySelector('[role="status"]') !== null;

    const hasAlertRole = document.querySelector('[role="alert"]') !== null;

    return {
      hasLoadingIndicator,
      hasSpinner,
      hasAriaBusy,
      hasProgressBar,
      hasStatusRole,
      hasAlertRole,
    };
  });

  const mechanismCount = [
    result.hasLoadingIndicator,
    result.hasSpinner,
    result.hasAriaBusy,
    result.hasProgressBar,
  ].filter(Boolean).length;

  const hasAnyStatus = result.hasStatusRole || result.hasAlertRole;

  if (mechanismCount >= 2) return 'excellent';
  if (mechanismCount === 1) return 'good';
  if (hasAnyStatus) return 'acceptable';
  return 'poor';
}

// ---------------------------------------------------------------------------
// Friction point detection
// ---------------------------------------------------------------------------

function detectFrictionPoints(actionResults: ActionResult[]): FrictionPoint[] {
  const frictionPoints: FrictionPoint[] = [];

  for (let i = 0; i < actionResults.length; i++) {
    const result = actionResults[i];
    const stepNumber = i + 1;
    const actionLabel = result.action.type;

    // Failed action — always high severity
    if (!result.success) {
      frictionPoints.push({
        step: stepNumber,
        action: actionLabel,
        issue: 'Action failed',
        severity: 'high',
        suggestion: `Investigate why the "${actionLabel}" step failed: ${result.message}`,
      });
      continue; // Don't also flag slow if it failed — failure is the primary concern
    }

    // Slow action thresholds (only for successful actions to avoid double-reporting)
    if (result.duration > SLOW_THRESHOLD_HIGH) {
      frictionPoints.push({
        step: stepNumber,
        action: actionLabel,
        issue: 'Slow action',
        severity: 'high',
        suggestion: `"${actionLabel}" took ${result.duration}ms. Investigate server response time or selector efficiency.`,
      });
    } else if (result.duration > SLOW_THRESHOLD_MEDIUM) {
      frictionPoints.push({
        step: stepNumber,
        action: actionLabel,
        issue: 'Noticeable delay',
        severity: 'medium',
        suggestion: `"${actionLabel}" took ${result.duration}ms. Consider optimising or adding a loading indicator.`,
      });
    }

    // navigate followed by a wait > LONG_WAIT_AFTER_NAV
    if (
      result.action.type === 'navigate' &&
      i + 1 < actionResults.length
    ) {
      const next = actionResults[i + 1];
      if (next.action.type === 'wait' && next.duration > LONG_WAIT_AFTER_NAV) {
        frictionPoints.push({
          step: i + 2, // the wait step
          action: 'wait',
          issue: 'Long wait after navigation',
          severity: 'medium',
          suggestion: `A ${next.duration}ms wait followed the navigation. The page may be loading slowly or the wait selector is inefficient.`,
        });
      }
    }
  }

  return frictionPoints;
}

// ---------------------------------------------------------------------------
// Overall flow grade
// ---------------------------------------------------------------------------

function gradeOverallFlow(
  frictionPoints: FrictionPoint[],
  averageStepDuration: number,
  navigationClarity: ExperienceGrade,
  feedbackQuality: ExperienceGrade,
): ExperienceGrade {
  // Any critical-level dimension drags the whole grade to critical
  if (navigationClarity === 'critical' || feedbackQuality === 'critical') {
    return 'critical';
  }

  const frictionCount = frictionPoints.length;
  const hasHighFriction = frictionPoints.some(f => f.severity === 'high');

  // 6+ friction points — poor or critical
  if (frictionCount >= 6) {
    return hasHighFriction ? 'critical' : 'poor';
  }

  // 3–5 friction points
  if (frictionCount >= 3) return 'acceptable';

  // 1–2 friction points
  if (frictionCount >= 1) return 'good';

  // 0 friction points — final grade depends on speed
  const isFastAverage = averageStepDuration <= SLOW_THRESHOLD_MEDIUM;
  return isFastAverage ? 'excellent' : 'good';
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function analyzeUxFlow(
  actionResults: ActionResult[],
  page: Page,
): Promise<UxFlowAnalysis> {
  const totalSteps = actionResults.length;
  const totalDuration = actionResults.reduce((sum, r) => sum + r.duration, 0);
  const averageStepDuration = totalSteps > 0 ? totalDuration / totalSteps : 0;

  // Find slowest step (fallback for empty array: step 0, empty action, 0ms)
  const slowestResult = actionResults.reduce<ActionResult | null>(
    (max, r) => (max === null || r.duration > max.duration ? r : max),
    null,
  );

  const slowestStep =
    slowestResult !== null
      ? {
          step: actionResults.indexOf(slowestResult) + 1,
          action: slowestResult.action.type,
          duration: slowestResult.duration,
        }
      : { step: 0, action: '', duration: 0 };

  const frictionPoints = detectFrictionPoints(actionResults);

  const [navigationClarity, feedbackQuality] = await Promise.all([
    checkNavigationClarity(page),
    checkFeedbackQuality(page),
  ]);

  const overallFlow = gradeOverallFlow(
    frictionPoints,
    averageStepDuration,
    navigationClarity,
    feedbackQuality,
  );

  return {
    totalSteps,
    totalDuration,
    averageStepDuration,
    slowestStep,
    frictionPoints,
    navigationClarity,
    feedbackQuality,
    overallFlow,
  };
}
