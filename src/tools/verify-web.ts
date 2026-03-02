import { runActions } from '../utils/playwright.js';
import { analyzeFailure } from '../utils/failure-advisor.js';
import type { WebVerifyParams, WebVerifyResult, ActionResult } from '../types.js';

export async function verifyWeb(params: WebVerifyParams): Promise<WebVerifyResult> {
  const { url, actions, session_id, pause_on_failure } = params;

  // eslint-disable-next-line no-useless-assignment
  let results: ActionResult[] = [];
  let browser;

  try {
    const outcome = await runActions(url, actions, { session_id, pause_on_failure });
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
    // Only close ephemeral browsers (session_id browsers are managed by BrowserSession)
    if (browser) {
      await browser.close();
    }
  }

  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;

  const baseResult: WebVerifyResult = {
    url,
    results,
    totalActions: results.length,
    passed,
    failed,
  };

  if (failed > 0) {
    const advice = analyzeFailure(baseResult);
    if (advice) baseResult.advice = advice;
  }

  return baseResult;
}
