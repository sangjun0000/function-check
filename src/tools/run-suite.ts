import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import type {
  Config,
  ConfigTarget,
  LocalVerifyResult,
  WebVerifyResult,
  HttpVerifyResult,
  SuiteResult,
  SuiteTargetResult,
  WebAction,
} from '../types.js';
import { verifyLocal } from './verify-local.js';
import { verifyWeb } from './verify-web.js';
import { generateReport } from './generate-report.js';
import { withRetry } from '../utils/retry.js';
import { substituteVariables } from '../utils/variables.js';
import { evaluateCondition } from '../utils/condition-evaluator.js';
import { loadPreviousResult, saveResult, compareResults } from '../utils/result-cache.js';

// ---------------------------------------------------------------------------
// Config loading (internalized from load-config.ts)
// ---------------------------------------------------------------------------

function isWebAction(obj: unknown): obj is WebAction {
  return typeof obj === 'object' && obj !== null && typeof (obj as Record<string, unknown>).type === 'string';
}

function isConfigTarget(obj: unknown): obj is ConfigTarget {
  if (typeof obj !== 'object' || obj === null) return false;
  const t = obj as Record<string, unknown>;
  if (t.type !== 'web' && t.type !== 'local' && t.type !== 'http') return false;
  if (typeof t.name !== 'string') return false;
  if (t.actions !== undefined && (!Array.isArray(t.actions) || !t.actions.every(isWebAction))) return false;
  if (t.skip_if !== undefined && typeof t.skip_if !== 'string') return false;
  if (t.run_if !== undefined && typeof t.run_if !== 'string') return false;
  if (t.group !== undefined && typeof t.group !== 'string') return false;
  if (t.depends_on !== undefined && (!Array.isArray(t.depends_on) || !t.depends_on.every((d) => typeof d === 'string'))) return false;
  if (t.on_failure !== undefined && t.on_failure !== 'skip_rest' && t.on_failure !== 'continue' && t.on_failure !== 'abort') return false;
  if (t.experience !== undefined && (typeof t.experience !== 'object' || t.experience === null || Array.isArray(t.experience))) return false;
  return true;
}

function isConfig(obj: unknown): obj is Config {
  if (typeof obj !== 'object' || obj === null) return false;
  const c = obj as Record<string, unknown>;
  if (typeof c.name !== 'string') return false;
  if (!Array.isArray(c.targets) || !c.targets.every(isConfigTarget)) return false;
  return true;
}

function detectCircularDependencies(targets: ConfigTarget[]): string | null {
  const nameSet = new Set(targets.map((t) => t.name));
  const depMap = new Map<string, string[]>();
  for (const t of targets) {
    depMap.set(t.name, t.depends_on ?? []);
  }

  for (const t of targets) {
    for (const dep of t.depends_on ?? []) {
      if (!nameSet.has(dep)) {
        throw new Error(`Target "${t.name}" depends_on unknown target "${dep}"`);
      }
    }
  }

  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  const path: string[] = [];

  for (const t of targets) {
    color.set(t.name, WHITE);
  }

  function dfs(node: string): string | null {
    color.set(node, GRAY);
    path.push(node);

    for (const dep of depMap.get(node) ?? []) {
      if (color.get(dep) === GRAY) {
        const cycleStart = path.indexOf(dep);
        return path.slice(cycleStart).join(' -> ') + ' -> ' + dep;
      }
      if (color.get(dep) === WHITE) {
        const cycle = dfs(dep);
        if (cycle !== null) return cycle;
      }
    }

    path.pop();
    color.set(node, BLACK);
    return null;
  }

  for (const t of targets) {
    if (color.get(t.name) === WHITE) {
      const cycle = dfs(t.name);
      if (cycle !== null) return cycle;
    }
  }

  return null;
}

async function loadConfig(config_path: string): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(config_path, 'utf-8');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Config file not found or unreadable: ${config_path}\n${message}`, { cause: err });
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(raw);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid YAML in config file: ${config_path}\n${message}`, { cause: err });
  }

  if (!isConfig(parsed)) {
    throw new Error(
      `Config file does not match expected structure. ` +
      `Expected: { name: string, targets: Array<{ type: 'web'|'local'|'http', name: string, ... }> }. ` +
      `Got: ${JSON.stringify(parsed, null, 2)}`
    );
  }

  const cycle = detectCircularDependencies(parsed.targets);
  if (cycle !== null) {
    throw new Error(`Circular dependency detected in config: ${cycle}`);
  }

  return parsed;
}

interface RunSuiteParams {
  config_path: string;
  output_path?: string;
  compare?: boolean;
}

type VerifyResult = LocalVerifyResult | WebVerifyResult | HttpVerifyResult;

function extractSuccessAndMessage(result: VerifyResult): { success: boolean; message: string } {
  if ('exitCode' in result) {
    return { success: result.success, message: result.message };
  }
  if ('assertions' in result) {
    return { success: result.success, message: result.message };
  }
  const webResult = result as WebVerifyResult;
  const success = webResult.failed === 0;
  const message = success
    ? `All ${webResult.totalActions} actions passed`
    : `${webResult.failed} of ${webResult.totalActions} actions failed`;
  return { success, message };
}

function applySubstitution(target: ConfigTarget, context: Map<string, string>): ConfigTarget {
  return substituteVariables(target, context) as ConfigTarget;
}

async function executeTarget(target: ConfigTarget): Promise<VerifyResult> {
  switch (target.type) {
    case 'local': {
      return verifyLocal({
        command: target.command ?? '',
        expected_exit_code: target.expected_exit_code,
        expected_output: target.expected_output,
        timeout: target.timeout,
        cwd: target.cwd,
      });
    }
    case 'web': {
      return verifyWeb({
        url: target.url ?? '',
        actions: target.actions ?? [],
        session_id: target.session_id,
        pause_on_failure: target.pause_on_failure,
      });
    }
    case 'http': {
      const { verifyHttp } = await import('./verify-http.js');
      return verifyHttp({
        method: (target.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') ?? 'GET',
        url: target.url ?? '',
        headers: target.headers,
        body: target.body,
        timeout: target.timeout,
        assert: target.assert,
        extract: target.extract,
        retries: target.retries ?? 0,
        retry_delay: target.retry_delay,
      });
    }
    default: {
      const exhaustive: never = target.type;
      throw new Error(`Unknown target type: ${String(exhaustive)}`);
    }
  }
}

function mergeExtractedIntoContext(result: VerifyResult, context: Map<string, string>): void {
  if (!('extracted' in result)) return;
  const httpResult = result as HttpVerifyResult;
  for (const [key, value] of Object.entries(httpResult.extracted)) {
    context.set(key, String(value));
  }
}

function shouldSkip(target: ConfigTarget, context: Map<string, string>): boolean {
  if (target.skip_if) {
    try {
      if (evaluateCondition(target.skip_if, context)) return true;
    } catch {
      // Malformed condition treated as not skipped
    }
  }
  if (target.run_if) {
    try {
      if (!evaluateCondition(target.run_if, context)) return true;
    } catch {
      // Malformed condition treated as not skipped
    }
  }
  return false;
}

function makeSkippedResult(target: ConfigTarget, message: string): SuiteTargetResult {
  return {
    name: target.name,
    type: target.type,
    success: true,
    skipped: true,
    duration: 0,
    message,
  };
}

async function runTarget(
  rawTarget: ConfigTarget,
  context: Map<string, string>
): Promise<{ result: SuiteTargetResult; verifyResult: VerifyResult | null }> {
  const target = applySubstitution(rawTarget, context);
  const targetStart = Date.now();

  if (shouldSkip(target, context)) {
    return { result: makeSkippedResult(target, 'Skipped by condition'), verifyResult: null };
  }

  let verifyResult: VerifyResult;
  if (target.retries && target.retries > 0) {
    verifyResult = await withRetry<VerifyResult>(
      () => executeTarget(target),
      {
        retries: target.retries,
        delay: target.retry_delay ?? 1000,
        shouldRetry: (r) => {
          if ('exitCode' in r) return !r.success;
          if ('assertions' in r) return !r.success;
          return (r as WebVerifyResult).failed > 0;
        },
      }
    );
  } else {
    verifyResult = await executeTarget(target);
  }

  const duration = Date.now() - targetStart;
  const { success, message } = extractSuccessAndMessage(verifyResult);

  return {
    result: { name: target.name, type: target.type, success, skipped: false, duration, message },
    verifyResult,
  };
}

// ---------------------------------------------------------------------------
// DAG topological sort (Kahn's algorithm)
// ---------------------------------------------------------------------------

function topologicalSort(targets: ConfigTarget[]): ConfigTarget[] {
  const nameToTarget = new Map<string, ConfigTarget>();
  for (const t of targets) nameToTarget.set(t.name, t);

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const t of targets) {
    inDegree.set(t.name, 0);
    dependents.set(t.name, []);
  }

  for (const t of targets) {
    for (const dep of t.depends_on ?? []) {
      inDegree.set(t.name, (inDegree.get(t.name) ?? 0) + 1);
      dependents.get(dep)!.push(t.name);
    }
  }

  const originalOrder = new Map<string, number>();
  targets.forEach((t, i) => originalOrder.set(t.name, i));

  const queue: string[] = targets
    .filter((t) => inDegree.get(t.name) === 0)
    .map((t) => t.name);

  const sorted: ConfigTarget[] = [];

  while (queue.length > 0) {
    queue.sort((a, b) => (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0));
    const name = queue.shift()!;
    sorted.push(nameToTarget.get(name)!);

    for (const dependent of dependents.get(name) ?? []) {
      const newDegree = (inDegree.get(dependent) ?? 1) - 1;
      inDegree.set(dependent, newDegree);
      if (newDegree === 0) queue.push(dependent);
    }
  }

  return sorted;
}

// ---------------------------------------------------------------------------
// Execution batch building
// ---------------------------------------------------------------------------

interface ExecutionBatch {
  group: string | null;
  targets: ConfigTarget[];
}

function buildExecutionBatches(targets: ConfigTarget[]): ExecutionBatch[] {
  const batches: ExecutionBatch[] = [];
  let i = 0;

  while (i < targets.length) {
    const t = targets[i];
    const groupName = t.group ?? null;

    if (groupName === null) {
      batches.push({ group: null, targets: [t] });
      i++;
    } else {
      const batchTargets: ConfigTarget[] = [];
      while (i < targets.length && targets[i].group === groupName) {
        batchTargets.push(targets[i]);
        i++;
      }
      batches.push({ group: groupName, targets: batchTargets });
    }
  }

  return batches;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export async function runSuite(params: RunSuiteParams): Promise<SuiteResult> {
  const { config_path, output_path, compare } = params;

  const config = await loadConfig(config_path);
  const context = new Map<string, string>();
  const results: SuiteTargetResult[] = [];

  const suiteStart = Date.now();

  const sorted = topologicalSort(config.targets);
  const batches = buildExecutionBatches(sorted);

  const failedTargets = new Set<string>();
  let abortSuite = false;

  for (const batch of batches) {
    if (abortSuite) {
      for (const target of batch.targets) {
        results.push(makeSkippedResult(target, 'Skipped: suite aborted'));
      }
      continue;
    }

    if (batch.group === null) {
      // ---- Sequential single target ----
      const target = batch.targets[0];

      if ((target.depends_on ?? []).some((dep) => failedTargets.has(dep))) {
        results.push(makeSkippedResult(target, 'Skipped: dependency failed'));
        continue;
      }

      const { result, verifyResult } = await runTarget(target, context);
      results.push(result);

      if (verifyResult) mergeExtractedIntoContext(verifyResult, context);

      if (!result.success && !result.skipped) {
        failedTargets.add(target.name);
        const onFailure = target.on_failure ?? 'abort';
        if (onFailure === 'abort') abortSuite = true;
        // skip_rest on a single-item batch is equivalent to continue
      }
    } else {
      // ---- Parallel group batch ----
      const blocked: ConfigTarget[] = [];
      const eligible: ConfigTarget[] = [];

      for (const target of batch.targets) {
        if ((target.depends_on ?? []).some((dep) => failedTargets.has(dep))) {
          blocked.push(target);
        } else {
          eligible.push(target);
        }
      }

      for (const target of blocked) {
        results.push(makeSkippedResult(target, 'Skipped: dependency failed'));
      }

      const parallelOutcomes = await Promise.all(
        eligible.map((target) => runTarget(target, context))
      );

      // Merge extracted variables after all parallel targets complete
      for (const { verifyResult } of parallelOutcomes) {
        if (verifyResult) mergeExtractedIntoContext(verifyResult, context);
      }

      let skipRestOfGroup = false;

      for (const { result } of parallelOutcomes) {
        if (skipRestOfGroup && !result.skipped) {
          results.push({ ...result, skipped: true, message: 'Skipped: skip_rest in group' });
          continue;
        }

        results.push(result);

        if (!result.success && !result.skipped) {
          failedTargets.add(result.name);
          const rawTarget = eligible.find((t) => t.name === result.name)!;
          const onFailure = rawTarget.on_failure ?? 'abort';

          if (onFailure === 'abort') {
            abortSuite = true;
            break;
          }
          if (onFailure === 'skip_rest') {
            skipRestOfGroup = true;
          }
          // 'continue' — proceed normally
        }
      }
    }
  }

  const suiteDuration = Date.now() - suiteStart;
  const passed = results.filter((r) => r.success && !r.skipped).length;
  const failed = results.filter((r) => !r.success).length;

  // Auto-compare against previous cached results when requested
  let regressionDiff: SuiteResult['regressionDiff'];
  if (compare) {
    const suiteId = config.name;
    const previous = await loadPreviousResult(suiteId);
    if (previous) {
      regressionDiff = compareResults(previous, results);
    }
    await saveResult(suiteId, results);
  }

  const report = await generateReport({
    title: config.name,
    results,
    output_path,
  });

  return {
    name: config.name,
    totalTargets: results.length,
    passed,
    failed,
    duration: suiteDuration,
    results,
    reportPath: report.filePath,
    context: Object.fromEntries(context),
    ...(regressionDiff ? { regressionDiff } : {}),
  };
}
