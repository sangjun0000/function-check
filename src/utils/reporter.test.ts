import { describe, it, expect } from 'vitest';
import { generateReportMarkdown } from './reporter.js';
import type { LocalVerifyResult, HttpVerifyResult, WebVerifyResult } from '../types.js';

function makeLocalResult(overrides: Partial<LocalVerifyResult> = {}): LocalVerifyResult {
  return {
    command: 'echo hello',
    exitCode: 0,
    stdout: 'hello\n',
    stderr: '',
    duration: 50,
    success: true,
    message: 'Command completed successfully (exit code 0)',
    ...overrides,
  };
}

function makeHttpResult(overrides: Partial<HttpVerifyResult> = {}): HttpVerifyResult {
  return {
    method: 'GET',
    url: 'http://example.com/api',
    status: 200,
    duration: 120,
    success: true,
    message: 'Request succeeded: 200 GET http://example.com/api',
    assertions: [],
    extracted: {},
    ...overrides,
  };
}

function makeWebResult(overrides: Partial<WebVerifyResult> = {}): WebVerifyResult {
  return {
    url: 'http://example.com',
    results: [
      {
        action: { type: 'navigate', url: 'http://example.com' },
        success: true,
        message: 'Navigated',
        duration: 200,
      },
    ],
    totalActions: 1,
    passed: 1,
    failed: 0,
    ...overrides,
  };
}

describe('generateReportMarkdown', () => {
  it('includes title and date in header', () => {
    const md = generateReportMarkdown('My Report', '2024-01-15', []);
    expect(md).toContain('# My Report');
    expect(md).toContain('**Date:** 2024-01-15');
  });

  it('shows 0/0 passed when results are empty', () => {
    const md = generateReportMarkdown('Empty', '2024-01-15', []);
    expect(md).toContain('**0/0 passed (0%)**');
  });

  it('counts a passing local result correctly', () => {
    const result = makeLocalResult({ success: true });
    const md = generateReportMarkdown('Local Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('**1/1 passed (100%)**');
  });

  it('counts a failing local result correctly', () => {
    const result = makeLocalResult({ success: false, exitCode: 1, message: 'Exit code mismatch' });
    const md = generateReportMarkdown('Local Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('**0/1 passed (0%)**');
  });

  it('counts a passing HTTP result correctly', () => {
    const result = makeHttpResult({ success: true });
    const md = generateReportMarkdown('HTTP Test', '2024-01-15', [{ type: 'http', result }]);
    expect(md).toContain('**1/1 passed (100%)**');
  });

  it('includes Local Verification table for local results', () => {
    const result = makeLocalResult();
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('## Local Verification');
    expect(md).toContain('`echo hello`');
    expect(md).toContain('PASS');
  });

  it('includes HTTP Verification table for HTTP results', () => {
    const result = makeHttpResult();
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'http', result }]);
    expect(md).toContain('## HTTP Verification');
    expect(md).toContain('GET');
    expect(md).toContain('http://example.com/api');
  });

  it('includes Web Verification table for web results', () => {
    const result = makeWebResult();
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'web', result }]);
    expect(md).toContain('## Web Verification');
    expect(md).toContain('Navigate to http://example.com');
  });

  it('includes Errors section when there are failures', () => {
    const result = makeLocalResult({
      success: false,
      exitCode: 1,
      message: 'Exit code mismatch: expected 0, got 1',
    });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('## Errors');
    expect(md).toContain('Exit code mismatch');
  });

  it('omits Errors section when all pass', () => {
    const result = makeLocalResult({ success: true });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).not.toContain('## Errors');
  });

  it('includes Failure Analysis section for failures', () => {
    const result = makeHttpResult({
      success: false,
      status: 404,
      message: '404 not found',
    });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'http', result }]);
    expect(md).toContain('## Failure Analysis');
    expect(md).toContain('**Possible cause:**');
    expect(md).toContain('**Suggested action:**');
  });

  it('includes environment section when provided', () => {
    const environment = {
      os: { type: 'Linux', version: '5.15', arch: 'x64' },
      nodeVersion: 'v20.0.0',
      npmVersion: '10.0.0',
      workingDirectory: '/home/user/project',
      timestamp: '2024-01-15T10:00:00Z',
      env: {},
    };
    const md = generateReportMarkdown('Test', '2024-01-15', [], { environment });
    expect(md).toContain('## Environment');
    expect(md).toContain('Linux');
    expect(md).toContain('v20.0.0');
  });

  it('includes comparison section when previousResults provided', () => {
    const prev = makeLocalResult({ success: true });
    const curr = makeLocalResult({ success: false, exitCode: 1, message: 'fail' });
    const md = generateReportMarkdown(
      'Test', '2024-01-15',
      [{ type: 'local', result: curr }],
      { previousResults: [{ type: 'local', result: prev }] }
    );
    expect(md).toContain('## Comparison with Previous Run');
    expect(md).toContain('Pass rate');
  });

  it('includes execution timeline for results with duration', () => {
    const result = makeLocalResult({ duration: 300 });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('## Execution Timeline');
    expect(md).toContain('300ms');
  });

  it('normalizes unwrapped local result', () => {
    const result = makeLocalResult();
    // pass without wrapper — should still be recognized
    const md = generateReportMarkdown('Test', '2024-01-15', [result]);
    expect(md).toContain('## Local Verification');
  });

  it('normalizes unwrapped HTTP result', () => {
    const result = makeHttpResult();
    const md = generateReportMarkdown('Test', '2024-01-15', [result]);
    expect(md).toContain('## HTTP Verification');
  });

  it('shows null exit code as "null" in local table', () => {
    const result = makeLocalResult({ exitCode: null, success: false, message: 'timeout' });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'local', result }]);
    expect(md).toContain('null');
  });

  it('shows assertion details in HTTP table', () => {
    const result = makeHttpResult({
      success: false,
      assertions: [
        { path: 'status', expected: 201, actual: 200, passed: false },
      ],
    });
    const md = generateReportMarkdown('Test', '2024-01-15', [{ type: 'http', result }]);
    expect(md).toContain('`status`');
    expect(md).toContain('201');
  });
});
