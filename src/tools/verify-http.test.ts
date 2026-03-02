import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the http-client module so tests don't make real network calls
vi.mock('../utils/http-client.js', () => ({
  executeHttpRequest: vi.fn(),
}));

import { executeHttpRequest } from '../utils/http-client.js';
import { verifyHttp } from './verify-http.js';
import type { HttpVerifyResult } from '../types.js';

const mockExecuteHttpRequest = vi.mocked(executeHttpRequest);

function makeSuccessResult(overrides: Partial<HttpVerifyResult> = {}): HttpVerifyResult {
  return {
    method: 'GET',
    url: 'http://example.com/api',
    status: 200,
    duration: 80,
    success: true,
    message: 'Request succeeded: 200 GET http://example.com/api',
    assertions: [],
    extracted: {},
    ...overrides,
  };
}

describe('verifyHttp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success result from executeHttpRequest unchanged', async () => {
    const mockResult = makeSuccessResult();
    mockExecuteHttpRequest.mockResolvedValue(mockResult);

    const result = await verifyHttp({ url: 'http://example.com/api' });

    expect(result.success).toBe(true);
    expect(result.status).toBe(200);
    expect(result.method).toBe('GET');
  });

  it('passes all params through to executeHttpRequest', async () => {
    mockExecuteHttpRequest.mockResolvedValue(makeSuccessResult());

    await verifyHttp({
      method: 'POST',
      url: 'http://example.com/api',
      headers: { Authorization: 'Bearer token' },
      body: { key: 'value' },
      timeout: 5000,
      assert: { status: 201 },
      extract: { id: '$.id' },
      retries: 2,
      retry_delay: 500,
    });

    expect(mockExecuteHttpRequest).toHaveBeenCalledWith({
      method: 'POST',
      url: 'http://example.com/api',
      headers: { Authorization: 'Bearer token' },
      body: { key: 'value' },
      timeout: 5000,
      assert: { status: 201 },
      extract: { id: '$.id' },
      retries: 2,
      retry_delay: 500,
    });
  });

  it('attaches advice when result is a failure', async () => {
    const failResult = makeSuccessResult({
      success: false,
      status: 401,
      message: '401 unauthorized',
    });
    mockExecuteHttpRequest.mockResolvedValue(failResult);

    const result = await verifyHttp({ url: 'http://example.com/api' });

    expect(result.success).toBe(false);
    expect(result.advice).toBeDefined();
    expect(result.advice?.category).toBe('http_401');
  });

  it('does not attach advice when result is successful', async () => {
    mockExecuteHttpRequest.mockResolvedValue(makeSuccessResult({ success: true }));

    const result = await verifyHttp({ url: 'http://example.com/api' });

    expect(result.advice).toBeUndefined();
  });

  it('attaches advice for connection refused failure', async () => {
    const failResult = makeSuccessResult({
      success: false,
      status: null,
      message: 'connect ECONNREFUSED 127.0.0.1:3000',
    });
    mockExecuteHttpRequest.mockResolvedValue(failResult);

    const result = await verifyHttp({ url: 'http://localhost:3000/api' });

    expect(result.advice?.category).toBe('connection_refused');
    expect(result.advice?.severity).toBe('critical');
  });

  it('attaches advice for 404 failure', async () => {
    const failResult = makeSuccessResult({
      success: false,
      status: 404,
      message: 'resource not found',
    });
    mockExecuteHttpRequest.mockResolvedValue(failResult);

    const result = await verifyHttp({ url: 'http://example.com/missing' });

    expect(result.advice?.category).toBe('http_404');
  });

  it('preserves assertions in the result', async () => {
    const assertions = [
      { path: 'status', expected: 200, actual: 200, passed: true },
      { path: '$.name', expected: 'Alice', actual: 'Bob', passed: false },
    ];
    mockExecuteHttpRequest.mockResolvedValue(makeSuccessResult({
      success: false,
      message: '1 assertion(s) failed',
      assertions,
    }));

    const result = await verifyHttp({ url: 'http://example.com/api' });

    expect(result.assertions).toHaveLength(2);
    expect(result.assertions[0].passed).toBe(true);
    expect(result.assertions[1].passed).toBe(false);
  });

  it('preserves extracted variables from response', async () => {
    mockExecuteHttpRequest.mockResolvedValue(makeSuccessResult({
      extracted: { userId: 'abc-123' },
    }));

    const result = await verifyHttp({ url: 'http://example.com/api', extract: { userId: '$.id' } });

    expect(result.extracted).toEqual({ userId: 'abc-123' });
  });
});
