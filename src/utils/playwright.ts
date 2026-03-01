import { chromium, Browser, Page } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebAction, ActionResult } from '../types.js';

const SCREENSHOTS_DIR = 'screenshots';
const DEFAULT_TIMEOUT = 5000;

async function ensureScreenshotsDir(): Promise<void> {
  await mkdir(SCREENSHOTS_DIR, { recursive: true });
}

async function executeAction(page: Page, action: WebAction, baseUrl: string): Promise<ActionResult> {
  const startTime = Date.now();

  try {
    switch (action.type) {
      case 'navigate': {
        const target = action.url ?? '';
        const href = target.startsWith('http') ? target : new URL(target, baseUrl).href;
        await page.goto(href, { waitUntil: 'load' });
        return {
          action,
          success: true,
          message: `Navigated to ${href}`,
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
        await locator.click();
        await locator.fill('');
        await locator.pressSequentially(action.value ?? '', { delay: 30 });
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
        const screenshotPath = join(SCREENSHOTS_DIR, filename);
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

export async function runActions(baseUrl: string, actions: WebAction[]): Promise<{
  browser: Browser;
  results: ActionResult[];
}> {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const results: ActionResult[] = [];

  for (const action of actions) {
    const result = await executeAction(page, action, baseUrl);
    results.push(result);
  }

  return { browser, results };
}
