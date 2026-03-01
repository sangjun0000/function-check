import type { WebVerifyResult, LocalVerifyResult, HttpVerifyResult } from '../types.js';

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
    // skip unrecognized items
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
    default: return action.type;
  }
}

export function generateReportMarkdown(
  title: string,
  date: string,
  results: unknown[]
): string {
  const normalized = normalizeResults(results);
  const webResults = normalized.filter((r): r is { type: 'web'; result: WebVerifyResult } => r.type === 'web');
  const localResults = normalized.filter((r): r is { type: 'local'; result: LocalVerifyResult } => r.type === 'local');
  const httpResults = normalized.filter((r): r is { type: 'http'; result: HttpVerifyResult } => r.type === 'http');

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

  const pct = totalItems > 0 ? Math.round((totalPassed / totalItems) * 100) : 0;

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
  const failures: Array<{ label: string; message: string }> = [];

  for (const { result } of webResults) {
    for (const actionResult of result.results) {
      if (!actionResult.success) {
        failures.push({
          label: describeAction(actionResult),
          message: actionResult.message,
        });
      }
    }
  }

  for (const { result } of localResults) {
    if (!result.success) {
      failures.push({
        label: `\`${result.command}\``,
        message: result.message,
      });
    }
  }

  for (const { result } of httpResults) {
    if (!result.success) {
      failures.push({
        label: `${result.method} ${result.url}`,
        message: result.message,
      });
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

  return lines.join('\n');
}
