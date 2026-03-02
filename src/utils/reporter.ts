import type {
  WebVerifyResult,
  LocalVerifyResult,
  HttpVerifyResult,
  FailureAnalysis,
  EnvironmentContext,
} from '../types.js';

type WrappedResult =
  | { type: 'web'; result: WebVerifyResult }
  | { type: 'local'; result: LocalVerifyResult }
  | { type: 'http'; result: HttpVerifyResult };

function isWebVerifyResult(item: unknown): item is WebVerifyResult {
  return typeof item === 'object' && item !== null && 'url' in item && 'results' in item && Array.isArray((item as WebVerifyResult).results);
}

function isLocalVerifyResult(item: unknown): item is LocalVerifyResult {
  return typeof item === 'object' && item !== null && 'command' in item && 'exitCode' in item;
}

function isHttpVerifyResult(item: unknown): item is HttpVerifyResult {
  return (
    typeof item === 'object' &&
    item !== null &&
    'method' in item &&
    'url' in item &&
    'assertions' in item &&
    Array.isArray((item as HttpVerifyResult).assertions)
  );
}

function isWrappedResult(item: unknown): item is WrappedResult {
  return (
    typeof item === 'object' &&
    item !== null &&
    'type' in item &&
    'result' in item &&
    (
      (item as WrappedResult).type === 'web' ||
      (item as WrappedResult).type === 'local' ||
      (item as WrappedResult).type === 'http'
    )
  );
}


function isSuiteTargetResult(item: unknown): item is { name: string; type: string; success: boolean; duration: number; message: string } {
  return (
    typeof item === 'object' &&
    item !== null &&
    'name' in item &&
    'type' in item &&
    'success' in item &&
    'duration' in item &&
    'message' in item
  );
}

function normalizeResults(results: unknown[]): WrappedResult[] {
  const normalized: WrappedResult[] = [];
  for (const item of results) {
    if (isWrappedResult(item)) {
      normalized.push(item);
    } else if (isWebVerifyResult(item)) {
      normalized.push({ type: 'web', result: item });
    } else if (isLocalVerifyResult(item)) {
      normalized.push({ type: 'local', result: item });
    } else if (isHttpVerifyResult(item)) {
      normalized.push({ type: 'http', result: item });
    }
    // skip unrecognized items (e.g. SuiteTargetResult without raw result)
  }
  return normalized;
}

function describeAction(result: WebVerifyResult['results'][number]): string {
  const { action } = result;
  switch (action.type) {
    case 'navigate': return `Navigate to ${action.url ?? ''}`;
    case 'click': return `Click ${action.selector ?? ''}`;
    case 'fill': return `Fill ${action.selector ?? ''} with "${action.value ?? ''}"`;
    case 'screenshot': return `Take screenshot "${action.name ?? ''}"`;
    case 'check_text': return `Check text "${action.expected ?? ''}" in ${action.selector ?? ''}`;
    case 'check_visible': return `Check visible: ${action.selector ?? ''}`;
    case 'wait': return `Wait ${action.timeout ?? 0}ms for ${action.selector ?? ''}`;
    case 'snapshot': return 'Take accessibility tree snapshot';
    case 'mock_route': return `Mock route "${action.pattern ?? ''}" → ${action.status ?? 200}`;
    case 'clear_mocks': return 'Clear all route mocks';
    case 'console_log': return `Capture console messages (${action.timeout ?? 500}ms)`;
    case 'evaluate': return `Evaluate JS: ${action.script ?? ''}`;
    default: return action.type;
  }
}

function inferPossibleCause(type: string, message: string): string {
  const lowerMsg = message.toLowerCase();

  if (lowerMsg.includes('timeout')) return 'The operation exceeded its time limit — the target may be slow or unresponsive.';
  if (lowerMsg.includes('econnrefused') || lowerMsg.includes('connection refused')) return 'The server refused the connection — it may not be running or the port is wrong.';
  if (lowerMsg.includes('enotfound') || lowerMsg.includes('dns')) return 'The hostname could not be resolved — check the URL or network connectivity.';
  if (lowerMsg.includes('401') || lowerMsg.includes('unauthorized')) return 'Authentication failed — credentials may be missing or expired.';
  if (lowerMsg.includes('403') || lowerMsg.includes('forbidden')) return 'Access was denied — the requester may lack required permissions.';
  if (lowerMsg.includes('404') || lowerMsg.includes('not found')) return 'The resource was not found — the URL path may be incorrect or the resource deleted.';
  if (lowerMsg.includes('500') || lowerMsg.includes('server error')) return 'The server returned an error — check server logs for details.';
  if (lowerMsg.includes('selector') || lowerMsg.includes('element')) return 'A DOM element was not found — the selector may be wrong or the page structure changed.';
  if (lowerMsg.includes('exit code')) return 'The command exited with an unexpected code — check the command and its dependencies.';
  if (lowerMsg.includes('expected') && lowerMsg.includes('actual')) return 'An assertion failed — the output does not match the expected value.';

  switch (type) {
    case 'web': return 'A browser action failed — the page may have changed or be slow to load.';
    case 'http': return 'An HTTP request failed — the endpoint may be unavailable or returning unexpected data.';
    case 'local': return 'A local command failed — check that the command exists and required dependencies are installed.';
    default: return 'An unexpected error occurred.';
  }
}

function inferSuggestedAction(type: string, message: string): string {
  const lowerMsg = message.toLowerCase();

  if (lowerMsg.includes('timeout')) return 'Increase the timeout value or investigate why the target is slow.';
  if (lowerMsg.includes('econnrefused') || lowerMsg.includes('connection refused')) return 'Ensure the server is running on the expected host and port.';
  if (lowerMsg.includes('enotfound') || lowerMsg.includes('dns')) return 'Verify the hostname is correct and that DNS resolution is working.';
  if (lowerMsg.includes('401') || lowerMsg.includes('unauthorized')) return 'Check and refresh authentication credentials or tokens.';
  if (lowerMsg.includes('403') || lowerMsg.includes('forbidden')) return 'Verify the role/permission configuration for the resource.';
  if (lowerMsg.includes('404') || lowerMsg.includes('not found')) return 'Confirm the URL is correct and the resource exists.';
  if (lowerMsg.includes('500') || lowerMsg.includes('server error')) return 'Investigate server-side logs to identify the root cause.';
  if (lowerMsg.includes('selector') || lowerMsg.includes('element')) return 'Update the CSS selector to match the current page structure.';
  if (lowerMsg.includes('exit code')) return 'Run the command manually and inspect the output to diagnose the failure.';
  if (lowerMsg.includes('expected') && lowerMsg.includes('actual')) return 'Review the expected value and update the assertion if the output is intentionally different.';

  switch (type) {
    case 'web': return 'Inspect the page manually and update selectors or action sequences as needed.';
    case 'http': return 'Test the endpoint directly and verify request format and response shape.';
    case 'local': return 'Run the command manually to see its output and check that all dependencies are available.';
    default: return 'Review the error message and inspect the target manually.';
  }
}

function formatDurationBar(duration: number, maxDuration: number): string {
  const barWidth = 20;
  const filled = maxDuration > 0 ? Math.round((duration / maxDuration) * barWidth) : 0;
  return '[' + '='.repeat(filled) + ' '.repeat(barWidth - filled) + ']';
}

export interface ReportOptions {
  environment?: EnvironmentContext;
  previousResults?: unknown[];
}

export function generateReportMarkdown(
  title: string,
  date: string,
  results: unknown[],
  options: ReportOptions = {}
): string {
  const { environment, previousResults } = options;
  const normalized = normalizeResults(results);
  const webResults = normalized.filter((r): r is { type: 'web'; result: WebVerifyResult } => r.type === 'web');
  const localResults = normalized.filter((r): r is { type: 'local'; result: LocalVerifyResult } => r.type === 'local');
  const httpResults = normalized.filter((r): r is { type: 'http'; result: HttpVerifyResult } => r.type === 'http');

  // Also handle suite target results for summary statistics
  const suiteResults = results.filter(isSuiteTargetResult);

  // Compute overall summary counts
  let totalPassed = 0;
  let totalItems = 0;

  for (const { result } of webResults) {
    totalPassed += result.passed;
    totalItems += result.totalActions;
  }
  for (const { result } of localResults) {
    totalItems += 1;
    if (result.success) totalPassed += 1;
  }
  for (const { result } of httpResults) {
    totalItems += 1;
    if (result.success) totalPassed += 1;
  }
  // Count suite target results when raw typed results are not available
  if (normalized.length === 0 && suiteResults.length > 0) {
    for (const r of suiteResults) {
      totalItems += 1;
      if (r.success) totalPassed += 1;
    }
  }

  const pct = totalItems > 0 ? Math.round((totalPassed / totalItems) * 100) : 0;

  // Compute duration stats from suite results or typed results
  const durationItems: Array<{ name: string; duration: number; success: boolean }> = [];
  if (suiteResults.length > 0) {
    for (const r of suiteResults) {
      durationItems.push({ name: r.name, duration: r.duration, success: r.success });
    }
  } else {
    for (const { result } of httpResults) {
      durationItems.push({ name: `${result.method} ${result.url}`, duration: result.duration, success: result.success });
    }
    for (const { result } of localResults) {
      durationItems.push({ name: result.command, duration: result.duration, success: result.success });
    }
    for (const { result } of webResults) {
      const totalDuration = result.results.reduce((sum, r) => sum + r.duration, 0);
      durationItems.push({ name: result.url, duration: totalDuration, success: result.failed === 0 });
    }
  }

  const avgDuration = durationItems.length > 0
    ? Math.round(durationItems.reduce((sum, d) => sum + d.duration, 0) / durationItems.length)
    : 0;
  const maxDuration = durationItems.length > 0 ? Math.max(...durationItems.map((d) => d.duration)) : 0;
  const minDuration = durationItems.length > 0 ? Math.min(...durationItems.map((d) => d.duration)) : 0;
  const slowestItem = durationItems.find((d) => d.duration === maxDuration);
  const fastestItem = durationItems.find((d) => d.duration === minDuration);

  const lines: string[] = [];

  // Header
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`**Date:** ${date}`);
  lines.push('');

  // Summary
  lines.push('## Summary');
  lines.push('');
  lines.push(`**${totalPassed}/${totalItems} passed (${pct}%)**`);
  lines.push('');

  // Summary Statistics (Task #5)
  if (durationItems.length > 0) {
    lines.push('### Statistics');
    lines.push('');
    lines.push(`| Metric | Value |`);
    lines.push(`|--------|-------|`);
    lines.push(`| Pass rate | ${pct}% |`);
    lines.push(`| Average duration | ${avgDuration}ms |`);
    lines.push(`| Slowest target | ${slowestItem?.name ?? 'N/A'} (${maxDuration}ms) |`);
    lines.push(`| Fastest target | ${fastestItem?.name ?? 'N/A'} (${minDuration}ms) |`);
    lines.push('');
  }

  // Execution Timeline (Task #5)
  if (durationItems.length > 0) {
    lines.push('## Execution Timeline');
    lines.push('');
    lines.push('```');
    for (const item of durationItems) {
      const bar = formatDurationBar(item.duration, maxDuration);
      const status = item.success ? 'PASS' : 'FAIL';
      const label = item.name.length > 30 ? item.name.slice(0, 27) + '...' : item.name.padEnd(30);
      lines.push(`${label} ${bar} ${item.duration}ms [${status}]`);
    }
    lines.push('```');
    lines.push('');
  }

  // Environment Section (Task #6)
  if (environment) {
    lines.push('## Environment');
    lines.push('');
    lines.push(`| Property | Value |`);
    lines.push(`|----------|-------|`);
    lines.push(`| OS | ${environment.os.type} ${environment.os.version} (${environment.os.arch}) |`);
    lines.push(`| Node.js | ${environment.nodeVersion} |`);
    lines.push(`| npm | ${environment.npmVersion} |`);
    if (environment.git) {
      lines.push(`| Git branch | ${environment.git.branch} |`);
      lines.push(`| Git commit | ${environment.git.commit} |`);
    }
    lines.push(`| Working directory | \`${environment.workingDirectory}\` |`);
    lines.push(`| Timestamp | ${environment.timestamp} |`);
    const envKeys = Object.keys(environment.env);
    if (envKeys.length > 0) {
      lines.push(`| Environment vars | ${envKeys.map((k) => `\`${k}=${environment.env[k]}\``).join(', ')} |`);
    }
    lines.push('');
  }

  // Web Verification Table
  if (webResults.length > 0) {
    lines.push('## Web Verification');
    lines.push('');
    lines.push('| # | Action | Result | Screenshot |');
    lines.push('|---|--------|--------|------------|');

    let rowNum = 1;
    for (const { result } of webResults) {
      for (const actionResult of result.results) {
        const status = actionResult.success ? 'PASS' : 'FAIL';
        const description = describeAction(actionResult);
        const screenshot = actionResult.screenshotPath
          ? `[view](${actionResult.screenshotPath})`
          : '-';
        lines.push(`| ${rowNum++} | ${description} | ${status} | ${screenshot} |`);
      }
    }
    lines.push('');
  }

  // Local Verification Table
  if (localResults.length > 0) {
    lines.push('## Local Verification');
    lines.push('');
    lines.push('| # | Command | Exit Code | Result |');
    lines.push('|---|---------|-----------|--------|');

    let rowNum = 1;
    for (const { result } of localResults) {
      const status = result.success ? 'PASS' : 'FAIL';
      const exitCode = result.exitCode !== null ? String(result.exitCode) : 'null';
      lines.push(`| ${rowNum++} | \`${result.command}\` | ${exitCode} | ${status} |`);
    }
    lines.push('');
  }

  // HTTP Verification Table
  if (httpResults.length > 0) {
    lines.push('## HTTP Verification');
    lines.push('');
    lines.push('| # | Method | URL | Status | Duration | Result |');
    lines.push('|---|--------|-----|--------|----------|--------|');

    let rowNum = 1;
    for (const { result } of httpResults) {
      const status = result.success ? 'PASS' : 'FAIL';
      const httpStatus = result.status !== null ? String(result.status) : 'N/A';
      const duration = `${result.duration}ms`;
      lines.push(`| ${rowNum++} | ${result.method} | ${result.url} | ${httpStatus} | ${duration} | ${status} |`);

      if (result.assertions.length > 0) {
        lines.push('');
        lines.push(`  **Assertions for request ${rowNum - 1}:**`);
        lines.push('');
        lines.push('  | Path | Expected | Actual | Result |');
        lines.push('  |------|----------|--------|--------|');
        for (const assertion of result.assertions) {
          const assertStatus = assertion.passed ? 'PASS' : 'FAIL';
          const expected = JSON.stringify(assertion.expected);
          const actual = JSON.stringify(assertion.actual);
          lines.push(`  | \`${assertion.path}\` | ${expected} | ${actual} | ${assertStatus} |`);
        }
        lines.push('');
      }
    }
    lines.push('');
  }

  // Errors Section
  const failures: Array<{ label: string; message: string; type: string }> = [];

  for (const { result } of webResults) {
    for (const actionResult of result.results) {
      if (!actionResult.success) {
        failures.push({
          label: describeAction(actionResult),
          message: actionResult.message,
          type: 'web',
        });
      }
    }
  }

  for (const { result } of localResults) {
    if (!result.success) {
      failures.push({
        label: `\`${result.command}\``,
        message: result.message,
        type: 'local',
      });
    }
  }

  for (const { result } of httpResults) {
    if (!result.success) {
      failures.push({
        label: `${result.method} ${result.url}`,
        message: result.message,
        type: 'http',
      });
    }
  }

  // Also collect suite failures when raw results are not available
  if (normalized.length === 0) {
    for (const r of suiteResults) {
      if (!r.success) {
        failures.push({ label: r.name, message: r.message, type: r.type });
      }
    }
  }

  if (failures.length > 0) {
    lines.push('## Errors');
    lines.push('');
    for (const failure of failures) {
      lines.push(`- **${failure.label}**: ${failure.message}`);
    }
    lines.push('');
  }

  // Failure Analysis Section (Task #5)
  if (failures.length > 0) {
    const failureAnalyses: FailureAnalysis[] = failures.map((f) => ({
      target: f.label,
      type: f.type,
      message: f.message,
      possible_cause: inferPossibleCause(f.type, f.message),
      suggested_action: inferSuggestedAction(f.type, f.message),
    }));

    lines.push('## Failure Analysis');
    lines.push('');
    for (const analysis of failureAnalyses) {
      lines.push(`### ${analysis.target}`);
      lines.push('');
      lines.push(`**Type:** ${analysis.type}`);
      lines.push('');
      lines.push(`**Error:** ${analysis.message}`);
      lines.push('');
      lines.push(`**Possible cause:** ${analysis.possible_cause}`);
      lines.push('');
      lines.push(`**Suggested action:** ${analysis.suggested_action}`);
      lines.push('');
    }

    // Structured failure_analysis block for AI agents (Task #5)
    lines.push('## Structured Data');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify({ failure_analysis: failureAnalyses }, null, 2));
    lines.push('```');
    lines.push('');
  }

  // Comparison with previous results (Task #5)
  if (previousResults !== undefined && previousResults.length > 0) {
    const prevNormalized = normalizeResults(previousResults);
    const prevPassed = prevNormalized.filter((r) => {
      if (r.type === 'web') return r.result.failed === 0;
      if (r.type === 'local') return r.result.success;
      return r.result.success;
    }).length;
    const prevTotal = prevNormalized.length;
    const prevPct = prevTotal > 0 ? Math.round((prevPassed / prevTotal) * 100) : 0;
    const trend = pct >= prevPct ? '+' : '';

    lines.push('## Comparison with Previous Run');
    lines.push('');
    lines.push(`| Metric | Previous | Current | Change |`);
    lines.push(`|--------|----------|---------|--------|`);
    lines.push(`| Pass rate | ${prevPct}% | ${pct}% | ${trend}${pct - prevPct}% |`);
    lines.push(`| Total targets | ${prevTotal} | ${normalized.length} | ${normalized.length - prevTotal} |`);
    lines.push('');
  }

  return lines.join('\n');
}
