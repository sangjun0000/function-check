import { executeHttpRequest } from '../utils/http-client.js';
import type { HttpVerifyParams, HttpVerifyResult } from '../types.js';

export async function verifyHttp(params: HttpVerifyParams): Promise<HttpVerifyResult> {
  return executeHttpRequest({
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
}
