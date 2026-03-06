import { chromium, Browser, Page, devices } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebAction, WebActionType, ActionResult } from '../types.js';
import { getOrCreateSession } from './browser-session.js';
import { defaultConfig } from './config.js';
import { saveBaseline, compareScreenshot } from './visual-regression.js';
import { auditAccessibility } from './accessibility-checker.js';
import { collectPerformanceMetrics } from './performance-collector.js';

const DEFAULT_TIMEOUT = 5000;

async function ensureScreenshotsDir(): Promise<void> {
  await mkdir(defaultConfig.screenshotsDir, { recursive: true });
}

export async function executeAction(page: Page, action: WebAction, baseUrl: string): Promise<ActionResult> {
  const startTime = Date.now();

  try {
    switch (action.type) {
      case 'navigate': {
        const target = action.url ?? '';
        const href = target.startsWith('http') ? target : new URL(target, baseUrl).href;
        const response = await page.goto(href, { waitUntil: 'load' });
        const httpStatus = response?.status() ?? 0;
        const isErrorStatus = httpStatus >= 400;
        return {
          action,
          success: !isErrorStatus,
          message: isErrorStatus
            ? `Navigation failed: HTTP ${httpStatus} at ${href}`
            : `Navigated to ${href} (HTTP ${httpStatus})`,
          duration: Date.now() - startTime,
        };
      }

      case 'click': {
        if (!action.selector) {
          return { action, success: false, message: 'click action requires a selector', duration: Date.now() - startTime };
        }
        await page.click(action.selector, { timeout: action.timeout ?? DEFAULT_TIMEOUT });
        return {
          action,
          success: true,
          message: `Clicked "${action.selector}"`,
          duration: Date.now() - startTime,
        };
      }

      case 'fill': {
        if (!action.selector) {
          return { action, success: false, message: 'fill action requires a selector', duration: Date.now() - startTime };
        }
        const locator = page.locator(action.selector).first();
        await locator.fill(action.value ?? '');
        return {
          action,
          success: true,
          message: `Filled "${action.selector}" with value`,
          duration: Date.now() - startTime,
        };
      }

      case 'screenshot': {
        await ensureScreenshotsDir();
        const name = action.name ?? 'screenshot';
        const timestamp = Date.now();
        const filename = `${name}-${timestamp}.png`;
        const screenshotPath = join(defaultConfig.screenshotsDir, filename);
        await page.screenshot({ path: screenshotPath });
        return {
          action,
          success: true,
          message: `Screenshot saved to ${screenshotPath}`,
          screenshotPath,
          duration: Date.now() - startTime,
        };
      }

      case 'check_text': {
        if (!action.selector) {
          return { action, success: false, message: 'check_text action requires a selector', duration: Date.now() - startTime };
        }
        const text = await page.textContent(action.selector);
        const actual = text ?? '';
        const expected = action.expected ?? '';
        const success = actual.includes(expected);
        return {
          action,
          success,
          message: success
            ? `Text check passed: "${expected}" found in element`
            : `Text check failed: expected "${expected}", got "${actual}"`,
          duration: Date.now() - startTime,
        };
      }

      case 'check_visible': {
        if (!action.selector) {
          return { action, success: false, message: 'check_visible action requires a selector', duration: Date.now() - startTime };
        }
        const visible = await page.isVisible(action.selector);
        return {
          action,
          success: visible,
          message: visible
            ? `Element "${action.selector}" is visible`
            : `Element "${action.selector}" is not visible`,
          duration: Date.now() - startTime,
        };
      }

      case 'wait': {
        if (!action.selector) {
          return { action, success: false, message: 'wait action requires a selector', duration: Date.now() - startTime };
        }
        await page.waitForSelector(action.selector, { timeout: action.timeout ?? DEFAULT_TIMEOUT });
        return {
          action,
          success: true,
          message: `Element "${action.selector}" appeared within timeout`,
          duration: Date.now() - startTime,
        };
      }

      // Task #1: Accessibility tree snapshot
      case 'snapshot': {
        // ariaSnapshot() on the body locator returns the accessibility tree as ARIA-annotated text
        const snapshot = await page.locator('body').ariaSnapshot();
        return {
          action,
          success: true,
          message: snapshot,
          duration: Date.now() - startTime,
        };
      }

      // Task #3: Network mocking — intercept a URL pattern
      case 'mock_route': {
        if (!action.pattern) {
          return { action, success: false, message: 'mock_route action requires a pattern', duration: Date.now() - startTime };
        }
        const status = action.status ?? 200;
        const body = action.body ?? '';
        const headers = action.headers ?? {};
        await page.route(action.pattern, (route) => {
          route.fulfill({ status, body, headers }).catch(() => {
            // Ignore fulfill errors if request was already handled
          });
        });
        return {
          action,
          success: true,
          message: `Mocked route "${action.pattern}" → ${status}`,
          duration: Date.now() - startTime,
        };
      }

      // Task #3: Clear all active route mocks
      case 'clear_mocks': {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        return {
          action,
          success: true,
          message: 'All route mocks cleared',
          duration: Date.now() - startTime,
        };
      }

      // Task #10: Capture browser console messages (attaches listener, reports current count)
      case 'console_log': {
        const messages: string[] = [];
        const handler = (msg: { type(): string; text(): string }) =>
          messages.push(`[${msg.type()}] ${msg.text()}`);
        page.on('console', handler);
        // Wait briefly to collect any pending messages
        await new Promise<void>((resolve) => setTimeout(resolve, action.timeout ?? 500));
        page.off('console', handler);
        return {
          action,
          success: true,
          message: messages.length > 0 ? messages.join('\n') : '(no console messages)',
          duration: Date.now() - startTime,
        };
      }

      // Task #10: Evaluate arbitrary JS in page
      case 'evaluate': {
        if (!action.script) {
          return { action, success: false, message: 'evaluate action requires a script', duration: Date.now() - startTime };
        }
        const evalResult = await page.evaluate(action.script);
        return {
          action,
          success: true,
          message: JSON.stringify(evalResult),
          duration: Date.now() - startTime,
        };
      }

      // Visual regression: compare or save baseline
      case 'visual_compare': {
        if (!action.name) {
          return { action, success: false, message: 'visual_compare action requires a name', duration: Date.now() - startTime };
        }
        const screenshotBuffer = await page.screenshot();
        const threshold = action.threshold ?? 0.1;
        const diffResult = await compareScreenshot(action.name, screenshotBuffer, threshold);
        if (diffResult.error?.includes('No baseline found')) {
          await saveBaseline(action.name, screenshotBuffer);
          return {
            action,
            success: true,
            message: `Baseline saved for "${action.name}" (first run)`,
            duration: Date.now() - startTime,
          };
        }
        return {
          action,
          success: diffResult.passed,
          message: diffResult.message ?? (diffResult.error ?? 'Visual comparison complete'),
          duration: Date.now() - startTime,
        };
      }

      // Accessibility audit
      case 'a11y_audit': {
        const auditResult = await auditAccessibility(page);
        const violationLines = auditResult.violations.map(
          (v) => `[${v.severity}] ${v.id}: ${v.description} (${v.selector})`
        ).join('\n');
        const summary = `A11y audit: ${auditResult.summary.total} violation(s) — critical: ${auditResult.summary.critical}, serious: ${auditResult.summary.serious}, moderate: ${auditResult.summary.moderate}, minor: ${auditResult.summary.minor}${violationLines ? '\n' + violationLines : ''}`;
        return {
          action,
          success: auditResult.passed,
          message: summary,
          duration: Date.now() - startTime,
        };
      }

      // Performance metrics collection
      case 'performance': {
        const metrics = await collectPerformanceMetrics(page);
        return {
          action,
          success: true,
          message: JSON.stringify(metrics, null, 2),
          duration: Date.now() - startTime,
        };
      }

      // Wait for network idle + DOM stable
      case 'wait_stable': {
        const timeout = action.timeout ?? 10000;
        await page.waitForLoadState('networkidle', { timeout });
        await page.evaluate((stableMs: number) => {
          return new Promise<void>((resolve) => {
            let timer: ReturnType<typeof setTimeout> | null = null;
            const observer = new MutationObserver(() => {
              if (timer) clearTimeout(timer);
              timer = setTimeout(() => {
                observer.disconnect();
                resolve();
              }, stableMs);
            });
            observer.observe(document.body, { childList: true, subtree: true, attributes: true });
            timer = setTimeout(() => {
              observer.disconnect();
              resolve();
            }, stableMs);
          });
        }, 300);
        return {
          action,
          success: true,
          message: 'Page is stable (network idle + DOM stable)',
          duration: Date.now() - startTime,
        };
      }

      default: {
        const exhaustive: never = action.type;
        return {
          action,
          success: false,
          message: `Unknown action type: ${exhaustive}`,
          duration: Date.now() - startTime,
        };
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      action,
      success: false,
      message: `Action failed: ${message}`,
      duration: Date.now() - startTime,
    };
  }
}

type NetworkThrottlePreset = 'slow-3g' | 'fast-3g' | 'offline';

interface NetworkConditions {
  downloadThroughput: number;
  uploadThroughput: number;
  latency: number;
  offline?: boolean;
}

const NETWORK_PRESETS: Record<NetworkThrottlePreset, NetworkConditions> = {
  'slow-3g': {
    downloadThroughput: (500 * 1024) / 8,
    uploadThroughput: (500 * 1024) / 8,
    latency: 400,
  },
  'fast-3g': {
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (768 * 1024) / 8,
    latency: 150,
  },
  'offline': {
    downloadThroughput: 0,
    uploadThroughput: 0,
    latency: 0,
    offline: true,
  },
};

async function applyNetworkThrottle(page: Page, preset: NetworkThrottlePreset): Promise<void> {
  const conditions = NETWORK_PRESETS[preset];
  const client = await page.context().newCDPSession(page);
  await client.send('Network.emulateNetworkConditions', {
    offline: conditions.offline ?? false,
    downloadThroughput: conditions.downloadThroughput,
    uploadThroughput: conditions.uploadThroughput,
    latency: conditions.latency,
  });
}

export async function runActions(
  baseUrl: string,
  actions: WebAction[],
  options: {
    session_id?: string;
    pause_on_failure?: boolean;
    headless?: boolean;
    network?: NetworkThrottlePreset;
    device?: string;
    record_video?: boolean;
  } = {}
): Promise<{
  browser?: Browser;
  results: ActionResult[];
  videoPath?: string;
}> {
  const { session_id, pause_on_failure = false, headless = true, network, device, record_video = false } = options;

  // Task #2: Use named session if session_id provided (video not supported with named sessions)
  if (session_id) {
    const { page } = await getOrCreateSession(session_id, undefined, headless);
    if (network) await applyNetworkThrottle(page, network);

    // Auto-collect page errors for session-based browsers too
    const sessionPageErrors: string[] = [];
    page.on('pageerror', (err) => {
      sessionPageErrors.push(err.message);
    });
    const sessionConsoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        sessionConsoleErrors.push(msg.text());
      }
    });

    const results: ActionResult[] = [];
    for (const action of actions) {
      const result = await executeAction(page, action, baseUrl);
      results.push(result);
      if (pause_on_failure && !result.success) break;
    }

    if (sessionPageErrors.length > 0) {
      results.push({
        action: { type: 'evaluate' as WebActionType, script: '(auto-detected page errors)' },
        success: false,
        message: `Uncaught JS errors detected:\n${sessionPageErrors.map((e) => `  - ${e}`).join('\n')}`,
        duration: 0,
      });
    }
    if (sessionConsoleErrors.length > 0) {
      results.push({
        action: { type: 'console_log' as WebActionType },
        success: false,
        message: `Browser console errors detected:\n${sessionConsoleErrors.map((e) => `  - ${e}`).join('\n')}`,
        duration: 0,
      });
    }

    // Clean up listeners to avoid stacking on reused sessions
    page.removeAllListeners('pageerror');
    page.removeAllListeners('console');

    // browser lifecycle managed by BrowserSession — don't return it
    return { results };
  }

  // Default: ephemeral browser
  const browser = await chromium.launch({ headless });

  // Build context options (device emulation + video recording)
  const deviceConfig = device && devices[device] ? devices[device] : null;
  const contextOptions = {
    ...(deviceConfig ? { viewport: deviceConfig.viewport, userAgent: deviceConfig.userAgent } : {}),
    ...(record_video ? { recordVideo: { dir: 'videos', size: { width: 1280, height: 720 } } } : {}),
  };
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();

  // Auto-collect page errors (uncaught JS exceptions)
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // Auto-collect console errors
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  // Apply network throttling if specified
  if (network) await applyNetworkThrottle(page, network);

  const results: ActionResult[] = [];

  for (const action of actions) {
    const result = await executeAction(page, action, baseUrl);
    results.push(result);
    if (pause_on_failure && !result.success) break;
  }

  // Append page errors as a synthetic failed action if any uncaught exceptions occurred
  if (pageErrors.length > 0) {
    results.push({
      action: { type: 'evaluate' as WebActionType, script: '(auto-detected page errors)' },
      success: false,
      message: `Uncaught JS errors detected:\n${pageErrors.map((e) => `  - ${e}`).join('\n')}`,
      duration: 0,
    });
  }

  // Append console errors as a warning action
  if (consoleErrors.length > 0) {
    results.push({
      action: { type: 'console_log' as WebActionType },
      success: false,
      message: `Browser console errors detected:\n${consoleErrors.map((e) => `  - ${e}`).join('\n')}`,
      duration: 0,
    });
  }

  let videoPath: string | undefined;
  if (record_video) {
    const hasFailed = results.some((r) => !r.success);
    const video = page.video();
    await context.close(); // must close context before accessing video path
    if (video) {
      if (hasFailed) {
        videoPath = await video.path();
      } else {
        // Delete video if all passed (save disk space)
        try {
          const savedPath = await video.path();
          const { unlink } = await import('node:fs/promises');
          await unlink(savedPath).catch(() => {});
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  } else {
    await context.close();
  }

  return { browser, results, videoPath };
}
