import { runActions } from '../utils/playwright.js';
import type { WebVerifyParams, WebVerifyResult, ActionResult } from '../types.js';

export async function verifyWeb(params: WebVerifyParams): Promise<WebVerifyResult> {
  const { url, actions } = params;

  let results: ActionResult[] = [];
  let browser;

  try {
    const outcome = await runActions(url, actions);
    browser = outcome.browser;
    results = outcome.results;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // Initial browser launch or navigation failure — report all actions as failed
    results = actions.map((action) => ({
      action,
      success: false,
      message: `Could not load URL "${url}": ${message}`,
      duration: 0,
    }));
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;

  return {
    url,
    results,
    totalActions: results.length,
    passed,
    failed,
  };
}
