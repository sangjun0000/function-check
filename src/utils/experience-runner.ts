import { chromium, Browser, Page } from 'playwright';
import { getOrCreateSession } from './browser-session.js';
import { executeAction } from './playwright.js';
import { injectPerformanceObservers, collectWebVitals } from './performance-collector.js';
import { analyzeUxFlow } from './ux-analyzer.js';
import { evaluateAccessibility } from './accessibility-checker.js';
import { analyzeErrorExperience } from './error-analyzer.js';
import type {
  WebAction,
  ActionResult,
  WebExperienceResult,
  ExperienceGrade,
} from '../types.js';

interface ExperienceOptions {
  session_id?: string;
  check_accessibility?: boolean;
  check_performance?: boolean;
  viewport?: { width: number; height: number };
  expected_load_time?: number;
}

function gradeOverall(
  perfGrade: ExperienceGrade,
  uxGrade: ExperienceGrade,
  errorGrade: ExperienceGrade,
  a11yGrade: ExperienceGrade,
): ExperienceGrade {
  const order: ExperienceGrade[] = ['excellent', 'good', 'acceptable', 'poor', 'critical'];
  const worst = Math.max(
    order.indexOf(perfGrade),
    order.indexOf(uxGrade),
    order.indexOf(errorGrade),
    order.indexOf(a11yGrade),
  );
  return order[worst];
}

function generateNarrative(result: Omit<WebExperienceResult, 'narrative'>): string {
  const lines: string[] = [];

  lines.push(`The website at ${result.url} was evaluated from a user experience perspective.`);

  // Performance narrative
  const perf = result.performance;
  if (perf.perceivedSpeed === 'excellent' || perf.perceivedSpeed === 'good') {
    lines.push(`Page load felt ${perf.perceivedSpeed} — first content appeared in ${perf.fcp}ms and the largest element rendered in ${perf.lcp}ms.`);
  } else {
    lines.push(`Page load was ${perf.perceivedSpeed} — users would wait ${perf.fcp}ms before seeing any content and ${perf.lcp}ms for the main content.`);
  }

  // UX narrative
  const ux = result.uxFlow;
  lines.push(`The user journey involved ${ux.totalSteps} steps taking ${ux.totalDuration}ms total.`);
  if (ux.frictionPoints.length > 0) {
    lines.push(`${ux.frictionPoints.length} friction point(s) were detected, including: ${ux.frictionPoints[0].issue}.`);
  }

  // Error narrative
  const err = result.errorExperience;
  if (err.errorsEncountered > 0) {
    const friendly = err.entries.filter((e) => e.isUserFriendly).length;
    lines.push(`${err.errorsEncountered} error(s) were encountered during the journey. ${friendly} of them had user-friendly messages.`);
  } else {
    lines.push('No errors were encountered during the user journey.');
  }

  // Accessibility narrative
  const a11y = result.accessibility;
  if (a11y.issues.length > 0) {
    lines.push(`${a11y.issues.length} accessibility issue(s) were found, with overall accessibility rated as ${a11y.overallAccessibility}.`);
  } else {
    lines.push('No accessibility issues were detected.');
  }

  lines.push(`Overall experience: ${result.overallExperience}.`);

  return lines.join(' ');
}

export async function runActionsWithExperienceAnalysis(
  baseUrl: string,
  actions: WebAction[],
  options: ExperienceOptions = {},
): Promise<WebExperienceResult> {
  const {
    session_id,
    check_accessibility = true,
    check_performance = true,
    viewport,
  } = options;

  let browser: Browser | undefined;
  let page: Page;

  if (session_id) {
    const session = await getOrCreateSession(session_id);
    page = session.page;
  } else {
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  }

  try {
    // Set viewport if specified
    if (viewport) {
      await page.setViewportSize(viewport);
    }

    // Inject performance observers before first navigation
    if (check_performance) {
      await injectPerformanceObservers(page);
    }

    // Execute actions and collect timing
    const actionResults: ActionResult[] = [];
    const errors: Array<{ source: string; message: string }> = [];
    const screenshots: string[] = [];

    for (const action of actions) {
      const result = await executeAction(page, action, baseUrl);
      actionResults.push(result);

      if (!result.success) {
        errors.push({ source: `Action: ${action.type}`, message: result.message });
      }
      if (result.screenshotPath) {
        screenshots.push(result.screenshotPath);
      }
    }

    // Collect performance metrics
    const performance = check_performance
      ? await collectWebVitals(page)
      : {
          ttfb: 0, fcp: 0, lcp: 0, cls: 0,
          domContentLoaded: 0, fullLoad: 0,
          perceivedSpeed: 'acceptable' as ExperienceGrade,
          responsiveness: 'acceptable' as ExperienceGrade,
          graded: [],
        };

    // Analyze UX flow
    const uxFlow = await analyzeUxFlow(actionResults, page);

    // Analyze error experience
    const errorExperience = analyzeErrorExperience(errors);

    // Evaluate accessibility
    const accessibility = check_accessibility
      ? await evaluateAccessibility(page)
      : {
          issues: [], keyboardNavigable: true, hasAriaLandmarks: true,
          imagesHaveAlt: true, formLabelsPresent: true,
          colorContrastIssues: 0, overallAccessibility: 'acceptable' as ExperienceGrade,
        };

    const overallExperience = gradeOverall(
      performance.perceivedSpeed,
      uxFlow.overallFlow,
      errorExperience.overallErrorExperience,
      accessibility.overallAccessibility,
    );

    const partial = {
      url: baseUrl,
      performance,
      uxFlow,
      errorExperience,
      accessibility,
      overallExperience,
      screenshots,
    };

    return {
      ...partial,
      narrative: generateNarrative(partial),
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
