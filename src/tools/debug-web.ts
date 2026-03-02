import { runActions } from '../utils/playwright.js';
import type { WebVerifyParams, WebVerifyResult, ActionResult } from '../types.js';

export async function debugWeb(params: WebVerifyParams): Promise<WebVerifyResult> {
  const { url, actions, session_id, pause_on_failure } = params;

  // eslint-disable-next-line no-useless-assignment
  let results: ActionResult[] = [];
  let browser;

  try {
    // Always launch headed (headless: false) for interactive debug mode
    const outcome = await runActions(url, actions, {
      session_id,
      pause_on_failure,
      headless: false,
    });
    browser = outcome.browser;
    results = outcome.results;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    results = actions.map((action) => ({
      action,
      success: false,
      message: `Could not load URL "${url}": ${message}`,
      duration: 0,
    }));
  } finally {
    // Only close ephemeral browsers; keep browser open on pause_on_failure
    if (browser && !pause_on_failure) {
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
