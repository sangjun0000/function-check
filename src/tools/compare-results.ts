import type { SuiteTargetResult, ResultDiff } from '../types.js';
import { loadPreviousResult, compareResults } from '../utils/result-cache.js';

interface CompareResultsParams {
  current_results: SuiteTargetResult[];
  suite_id?: string;
}

interface CompareResultsOutput {
  diff: ResultDiff;
  summary: string;
  hasPrevious: boolean;
}

export async function compareResultsTool(params: CompareResultsParams): Promise<CompareResultsOutput> {
  const { current_results, suite_id } = params;
  const suiteId = suite_id ?? 'default';

  const previous = await loadPreviousResult(suiteId);

  if (!previous) {
    return {
      diff: {
        newFailures: current_results.filter((r) => !r.success),
        fixedTests: [],
        regressions: [],
        unchanged: current_results.filter((r) => r.success),
      },
      summary: 'No previous results found for comparison. Showing current results only.',
      hasPrevious: false,
    };
  }

  const diff = compareResults(previous, current_results);

  const parts: string[] = [];
  if (diff.regressions.length > 0) {
    parts.push(`${diff.regressions.length} regression(s)`);
  }
  if (diff.newFailures.length > 0) {
    parts.push(`${diff.newFailures.length} new failure(s)`);
  }
  if (diff.fixedTests.length > 0) {
    parts.push(`${diff.fixedTests.length} fixed test(s)`);
  }
  if (diff.unchanged.length > 0) {
    parts.push(`${diff.unchanged.length} unchanged`);
  }

  const summary = parts.length > 0
    ? `Compared to ${previous.timestamp}: ${parts.join(', ')}`
    : `No changes compared to ${previous.timestamp}`;

  return { diff, summary, hasPrevious: true };
}
