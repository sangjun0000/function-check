import { executeHttpRequest } from '../utils/http-client.js';
import { analyzeFailure } from '../utils/failure-advisor.js';
import { mergeVariables } from '../utils/session-context.js';
import type { HttpVerifyParams, HttpVerifyResult } from '../types.js';

export async function verifyHttp(params: HttpVerifyParams): Promise<HttpVerifyResult> {
  const result = await executeHttpRequest({
    method: params.method,
    url: params.url,
    headers: params.headers,
    body: params.body,
    timeout: params.timeout,
    assert: params.assert,
    extract: params.extract,
    retries: params.retries,
    retry_delay: params.retry_delay,
  });

  // Auto-store extracted variables in session context for cross-tool access
  if (result.extracted && Object.keys(result.extracted).length > 0) {
    mergeVariables(result.extracted);
  }

  if (!result.success) {
    const advice = analyzeFailure(result);
    if (advice) result.advice = advice;
  }

  return result;
}
