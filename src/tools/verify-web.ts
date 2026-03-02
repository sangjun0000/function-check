import { runActions } from '../utils/playwright.js';
import { analyzeFailure } from '../utils/failure-advisor.js';
import { withRetry } from '../utils/retry.js';
import { getAllVariables } from '../utils/session-context.js';
import { substituteVariables } from '../utils/variables.js';
import type { WebVerifyParams, WebVerifyResult, ActionResult } from '../types.js';

export async function verifyWeb(params: WebVerifyParams): Promise<WebVerifyResult> {
  const { url, actions, session_id, pause_on_failure, headed, retries = 0, retry_delay = 1000, network, device, record_video } = params;

  // Apply session context variables to actions via template substitution
  const sessionVars = new Map(
    [...getAllVariables().entries()].map(([k, v]) => [k, String(v)])
  );
  const resolvedActions = substituteVariables(actions, sessionVars) as typeof actions;

  let capturedVideoPath: string | undefined;

  const results = await withRetry(
    async () => {
      // eslint-disable-next-line no-useless-assignment
      let attemptResults: ActionResult[] = [];
      let browser;

      try {
        const outcome = await runActions(url, resolvedActions, { session_id, pause_on_failure, headless: !headed, network, device, record_video });
        browser = outcome.browser;
        attemptResults = outcome.results;
        if (outcome.videoPath) capturedVideoPath = outcome.videoPath;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        // Initial browser launch or navigation failure — report all actions as failed
        attemptResults = resolvedActions.map((action) => ({
          action,
          success: false,
          message: `Could not load URL "${url}": ${message}`,
          duration: 0,
        }));
      } finally {
        // Only close ephemeral browsers; keep open when headed + pause_on_failure for inspection
        if (browser && !(headed && pause_on_failure)) {
          await browser.close();
        }
      }

      return attemptResults;
    },
    {
      retries,
      delay: retry_delay,
      shouldRetry: (r) => r.some((action) => !action.success),
    }
  );

  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;

  const baseResult: WebVerifyResult = {
    url,
    results,
    totalActions: results.length,
    passed,
    failed,
  };

  if (capturedVideoPath) baseResult.videoPath = capturedVideoPath;

  if (failed > 0) {
    const advice = analyzeFailure(baseResult);
    if (advice) baseResult.advice = advice;
  }

  return baseResult;
}
