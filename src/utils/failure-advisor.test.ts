import { describe, it, expect } from 'vitest';
import { analyzeFailure } from './failure-advisor.js';

describe('analyzeFailure', () => {
  it('returns undefined for a successful result', () => {
    expect(analyzeFailure({ success: true, message: 'ok' })).toBeUndefined();
  });

  it('returns undefined for non-object input', () => {
    expect(analyzeFailure(null)).toBeUndefined();
    expect(analyzeFailure('string')).toBeUndefined();
    expect(analyzeFailure(42)).toBeUndefined();
  });

  it('detects selector_not_found category from "selector" in message', () => {
    const advice = analyzeFailure({ success: false, message: 'selector .btn not found' });
    expect(advice?.category).toBe('selector_not_found');
    expect(advice?.severity).toBe('warning');
    expect(advice?.possible_causes.length).toBeGreaterThan(0);
    expect(advice?.suggested_actions.length).toBeGreaterThan(0);
  });

  it('detects selector_not_found from "locator" in message', () => {
    const advice = analyzeFailure({ success: false, message: 'locator failed' });
    expect(advice?.category).toBe('selector_not_found');
  });

  it('detects timeout category', () => {
    const advice = analyzeFailure({ success: false, message: 'Request timed out after 5000ms' });
    expect(advice?.category).toBe('timeout');
    expect(advice?.severity).toBe('warning');
  });

  it('detects timeout from "timed out" variant', () => {
    const advice = analyzeFailure({ success: false, message: 'Operation timed out' });
    expect(advice?.category).toBe('timeout');
  });

  it('detects http_401 from status code 401', () => {
    const advice = analyzeFailure({ success: false, status: 401, message: 'Unauthorized' });
    expect(advice?.category).toBe('http_401');
    expect(advice?.severity).toBe('critical');
  });

  it('detects http_401 from "unauthorized" in message', () => {
    const advice = analyzeFailure({ success: false, message: '401 unauthorized' });
    expect(advice?.category).toBe('http_401');
  });

  it('detects http_403 from status code 403', () => {
    const advice = analyzeFailure({ success: false, status: 403, message: 'Forbidden' });
    expect(advice?.category).toBe('http_403');
    expect(advice?.severity).toBe('critical');
  });

  it('detects http_404 from status code 404', () => {
    const advice = analyzeFailure({ success: false, status: 404, message: 'Not Found' });
    expect(advice?.category).toBe('http_404');
    expect(advice?.severity).toBe('warning');
  });

  it('detects http_404 from "not found" in message', () => {
    const advice = analyzeFailure({ success: false, message: 'resource not found' });
    expect(advice?.category).toBe('http_404');
  });

  it('detects http_500 from status code 500', () => {
    const advice = analyzeFailure({ success: false, status: 500, message: 'Internal Server Error' });
    expect(advice?.category).toBe('http_500');
    expect(advice?.severity).toBe('critical');
  });

  it('detects http_500 for status >= 500', () => {
    const advice = analyzeFailure({ success: false, status: 503, message: 'Service Unavailable' });
    expect(advice?.category).toBe('http_500');
  });

  it('detects connection_refused from ECONNREFUSED', () => {
    const advice = analyzeFailure({ success: false, message: 'connect ECONNREFUSED 127.0.0.1:3000' });
    expect(advice?.category).toBe('connection_refused');
    expect(advice?.severity).toBe('critical');
  });

  it('detects connection_refused from "connection refused" text', () => {
    const advice = analyzeFailure({ success: false, message: 'connection refused' });
    expect(advice?.category).toBe('connection_refused');
  });

  it('detects command_not_found from ENOENT', () => {
    const advice = analyzeFailure({ success: false, message: 'spawn ENOENT' });
    expect(advice?.category).toBe('command_not_found');
    expect(advice?.severity).toBe('critical');
  });

  it('detects command_not_found when message contains "enoent" (case-insensitive)', () => {
    // "not found" alone is swallowed by http_404 check first.
    // ENOENT in the message reaches command_not_found correctly.
    const advice = analyzeFailure({ success: false, message: 'spawn enoent' });
    expect(advice?.category).toBe('command_not_found');
  });

  it('detects nonzero_exit_code from exitCode', () => {
    const advice = analyzeFailure({ success: false, exitCode: 1, message: 'Exit code mismatch' });
    expect(advice?.category).toBe('nonzero_exit_code');
    expect(advice?.severity).toBe('warning');
  });

  it('returns undefined when no category matches and no results array', () => {
    const advice = analyzeFailure({ success: false, message: 'something strange happened' });
    expect(advice).toBeUndefined();
  });

  it('detects web timeout from results array messages', () => {
    const advice = analyzeFailure({
      success: false,
      results: [
        { success: false, message: 'Navigation timed out after 30000ms' },
      ],
    });
    expect(advice?.category).toBe('timeout');
  });

  it('detects web selector_not_found from results array', () => {
    const advice = analyzeFailure({
      success: false,
      results: [
        { success: false, message: 'selector .missing not found' },
      ],
    });
    expect(advice?.category).toBe('selector_not_found');
  });

  it('returns web_action_failure for generic web failures', () => {
    const advice = analyzeFailure({
      success: false,
      results: [
        { success: false, message: 'click failed for unknown reason' },
      ],
    });
    expect(advice?.category).toBe('web_action_failure');
    expect(advice?.severity).toBe('info');
  });

  it('returns undefined for web result with all successful actions', () => {
    const advice = analyzeFailure({
      success: false,
      results: [
        { success: true, message: 'ok' },
      ],
    });
    expect(advice).toBeUndefined();
  });
});
