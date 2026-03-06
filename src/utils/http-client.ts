import { JSONPath } from 'jsonpath-plus';
// AJV v8 exports a CJS module; use createRequire for correct instantiation under Node16 ESM
import { createRequire } from 'node:module';
const _require = createRequire(import.meta.url);
const AjvClass = _require('ajv');
import type { HttpAssertions, AssertionDetail, HttpVerifyResult } from '../types.js';
import { defaultConfig } from './config.js';

const ajv = new AjvClass();

const DEFAULT_TIMEOUT = defaultConfig.defaultHttpTimeoutMs;
const DEFAULT_RETRIES = 0;
const DEFAULT_RETRY_DELAY = 1000;
const BODY_TRUNCATE_LENGTH = 5000;

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return a === b;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;

  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], (b as unknown[])[i])) return false;
    }
    return true;
  }

  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const aKeys = Object.keys(aObj);
  const bKeys = Object.keys(bObj);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bObj, key)) return false;
    if (!deepEqual(aObj[key], bObj[key])) return false;
  }
  return true;
}

function isRegexPattern(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && value.lastIndexOf('/') > 0;
}

function parseRegexPattern(pattern: string): RegExp {
  const lastSlash = pattern.lastIndexOf('/');
  const body = pattern.slice(1, lastSlash);
  const flags = pattern.slice(lastSlash + 1);
  return new RegExp(body, flags);
}

interface RequestOptions {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout: number;
  assert?: HttpAssertions;
  extract?: Record<string, string>;
}

interface AttemptResult {
  status: number | null;
  duration: number;
  responseBody: string | null;
  responseHeaders: Record<string, string> | null;
  networkError: string | null;
}

async function attemptRequest(options: RequestOptions): Promise<AttemptResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeout);

  const startTime = Date.now();

  try {
    const fetchOptions: RequestInit = {
      method: options.method,
      headers: options.headers,
      signal: controller.signal,
    };

    if (options.body !== undefined) {
      fetchOptions.body = JSON.stringify(options.body);
      const hasContentType = Object.keys(options.headers ?? {}).some(
        (k) => k.toLowerCase() === 'content-type'
      );
      if (!hasContentType) {
        fetchOptions.headers = {
          'Content-Type': 'application/json',
          ...options.headers,
        };
      }
    }

    const response = await fetch(options.url, fetchOptions);
    const duration = Date.now() - startTime;
    const responseBody = await response.text();

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    return {
      status: response.status,
      duration,
      responseBody,
      responseHeaders,
      networkError: null,
    };
  } catch (err: unknown) {
    const duration = Date.now() - startTime;
    let errorMessage = 'Unknown network error';

    if (err instanceof Error) {
      if (err.name === 'AbortError') {
        errorMessage = `Request timed out after ${options.timeout}ms`;
      } else {
        errorMessage = err.message;
      }
    }

    return {
      status: null,
      duration,
      responseBody: null,
      responseHeaders: null,
      networkError: errorMessage,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function runJsonPathAssertions(
  jsonBody: unknown,
  jsonAssertions: Record<string, unknown>
): AssertionDetail[] {
  const results: AssertionDetail[] = [];

  for (const [path, expected] of Object.entries(jsonAssertions)) {
    let actual: unknown;
    try {
      const matches = JSONPath({ path, json: jsonBody as object, wrap: true }) as unknown as unknown[];
      actual = matches.length > 0 ? matches[0] : undefined;
    } catch {
      actual = undefined;
    }

    let passed: boolean;
    if (isRegexPattern(expected)) {
      const regex = parseRegexPattern(expected);
      passed = typeof actual === 'string' ? regex.test(actual) : regex.test(String(actual));
    } else {
      passed = deepEqual(actual, expected);
    }

    results.push({ path, expected, actual, passed });
  }

  return results;
}

function runAssertions(
  assert: HttpAssertions,
  status: number,
  responseBody: string,
  responseHeaders: Record<string, string>
): AssertionDetail[] {
  const results: AssertionDetail[] = [];

  // Status assertion
  if (assert.status !== undefined) {
    results.push({
      path: 'status',
      expected: assert.status,
      actual: status,
      passed: status === assert.status,
    });
  }

  // Header assertions (case-insensitive)
  if (assert.headers) {
    for (const [headerName, expectedValue] of Object.entries(assert.headers)) {
      const normalizedName = headerName.toLowerCase();
      const actual = responseHeaders[normalizedName] ?? responseHeaders[headerName] ?? undefined;
      const passed = actual !== undefined && actual.toLowerCase().includes(expectedValue.toLowerCase());
      results.push({
        path: `headers.${headerName}`,
        expected: expectedValue,
        actual,
        passed,
      });
    }
  }

  // Body contains assertion
  if (assert.body_contains !== undefined) {
    const passed = responseBody.includes(assert.body_contains);
    results.push({
      path: 'body_contains',
      expected: assert.body_contains,
      actual: passed ? '(found)' : '(not found)',
      passed,
    });
  }

  // JSONPath assertions
  if (assert.json) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(responseBody);
    } catch {
      parsedBody = null;
    }

    const jsonResults = runJsonPathAssertions(parsedBody, assert.json);
    results.push(...jsonResults);
  }

  // JSON Schema assertion
  if (assert.schema) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(responseBody);
    } catch {
      parsedBody = null;
    }

    const validate = ajv.compile(assert.schema);
    const valid = validate(parsedBody);
    const errors = validate.errors;
    results.push({
      path: 'schema',
      expected: assert.schema,
      actual: valid ? '(valid)' : (errors ? JSON.stringify(errors) : '(invalid)'),
      passed: valid,
    });
  }

  return results;
}

function extractVariables(
  extract: Record<string, string>,
  responseBody: string
): Record<string, unknown> {
  const extracted: Record<string, unknown> = {};

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(responseBody);
  } catch {
    parsedBody = null;
  }

  if (parsedBody === null) {
    return extracted;
  }

  for (const [varName, jsonPath] of Object.entries(extract)) {
    try {
      const matches = JSONPath({ path: jsonPath, json: parsedBody as object, wrap: true }) as unknown as unknown[];
      extracted[varName] = matches.length > 0 ? matches[0] : undefined;
    } catch {
      extracted[varName] = undefined;
    }
  }

  return extracted;
}

export async function executeHttpRequest(options: {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
  assert?: HttpAssertions;
  extract?: Record<string, string>;
  retries?: number;
  retry_delay?: number;
  strict?: boolean;
}): Promise<HttpVerifyResult> {
  const method = options.method ?? 'GET';
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const retries = options.retries ?? DEFAULT_RETRIES;
  const retryDelay = options.retry_delay ?? DEFAULT_RETRY_DELAY;

  const requestOptions: RequestOptions = {
    method,
    url: options.url,
    headers: options.headers,
    body: options.body,
    timeout,
    assert: options.assert,
    extract: options.extract,
  };

  let lastAttempt: AttemptResult | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const delay = retryDelay * Math.pow(2, attempt - 1);
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }

    lastAttempt = await attemptRequest(requestOptions);

    // Stop retrying on success or non-network errors
    if (lastAttempt.networkError === null) {
      break;
    }
  }

  const attempt = lastAttempt!;

  // Network error — no response to process
  if (attempt.networkError !== null) {
    return {
      method,
      url: options.url,
      status: null,
      duration: attempt.duration,
      success: false,
      message: attempt.networkError,
      assertions: [],
      extracted: {},
    };
  }

  const status = attempt.status!;
  const responseBody = attempt.responseBody!;
  const responseHeaders = attempt.responseHeaders!;

  // Run assertions
  const assertions = options.assert
    ? runAssertions(options.assert, status, responseBody, responseHeaders)
    : [];

  // Extract variables
  const extracted = options.extract
    ? extractVariables(options.extract, responseBody)
    : {};

  // Strict mode: fail on 4xx/5xx even without explicit assertions
  const strict = options.strict !== false;
  const isErrorStatus = status >= 400;
  const statusFailedInStrict = strict && isErrorStatus && !options.assert?.status;

  if (statusFailedInStrict) {
    assertions.push({
      path: 'status (strict)',
      expected: '2xx/3xx',
      actual: status,
      passed: false,
    });
  }

  const allPassed = assertions.length === 0 || assertions.every((a) => a.passed);
  const failedCount = assertions.filter((a) => !a.passed).length;

  let message: string;
  if (allPassed) {
    message = `Request succeeded: ${status} ${method} ${options.url}`;
  } else if (statusFailedInStrict) {
    message = `HTTP ${status} error (strict mode) — server returned error status for ${method} ${options.url}`;
  } else {
    message = `${failedCount} assertion(s) failed`;
  }

  return {
    method,
    url: options.url,
    status,
    duration: attempt.duration,
    success: allPassed,
    message,
    assertions,
    extracted,
    body: responseBody.length > BODY_TRUNCATE_LENGTH
      ? responseBody.slice(0, BODY_TRUNCATE_LENGTH) + '...[truncated]'
      : responseBody,
    headers: responseHeaders,
  };
}
