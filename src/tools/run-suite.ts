import type {
  ConfigTarget,
  LocalVerifyResult,
  WebVerifyResult,
  HttpVerifyResult,
  SuiteResult,
  SuiteTargetResult,
} from '../types.js';
import { loadConfig } from './load-config.js';
import { verifyLocal } from './verify-local.js';
import { verifyWeb } from './verify-web.js';
import { generateReport } from './generate-report.js';
import { withRetry } from '../utils/retry.js';
import { substituteVariables } from '../utils/variables.js';

interface RunSuiteParams {
  config_path: string;
  output_path?: string;
}

type VerifyResult = LocalVerifyResult | WebVerifyResult | HttpVerifyResult;

function extractSuccessAndMessage(target: ConfigTarget, result: VerifyResult): { success: boolean; message: string } {
  if ('exitCode' in result) {
    // LocalVerifyResult
    return { success: result.success, message: result.message };
  }
  if ('assertions' in result) {
    // HttpVerifyResult
    return { success: result.success, message: result.message };
  }
  // WebVerifyResult — success if all actions passed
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
      });
    }

    case 'http': {
      // Dynamic import to avoid hard dependency on verify-http (Task 1's module)
      const { verifyHttp } = await import('./verify-http.js');
      return verifyHttp({
        method: (target.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') ?? 'GET',
        url: target.url ?? '',
        headers: target.headers,
        body: target.body,
        timeout: target.timeout,
        assert: target.assert,
        extract: target.extract,
        retries: 0, // retries handled at suite level
        retry_delay: target.retry_delay,
      });
    }

    default: {
      const exhaustive: never = target.type;
      throw new Error(`Unknown target type: ${String(exhaustive)}`);
    }
  }
}

function mergeExtractedIntoContext(
  result: VerifyResult,
  context: Map<string, string>
): void {
  if (!('extracted' in result)) return;
  const httpResult = result as HttpVerifyResult;
  for (const [key, value] of Object.entries(httpResult.extracted)) {
    context.set(key, String(value));
  }
}

export async function runSuite(params: RunSuiteParams): Promise<SuiteResult> {
  const { config_path, output_path } = params;

  const config = await loadConfig(config_path);
  const context = new Map<string, string>();
  const results: SuiteTargetResult[] = [];

  const suiteStart = Date.now();

  for (const rawTarget of config.targets) {
    const target = applySubstitution(rawTarget, context);
    const targetStart = Date.now();

    let result: VerifyResult;

    if (target.retries && target.retries > 0) {
      result = await withRetry<VerifyResult>(
        () => executeTarget(target),
        {
          retries: target.retries,
          delay: target.retry_delay ?? 1000,
          shouldRetry: (r) => {
            if ('exitCode' in r) return !r.success;
            if ('assertions' in r) return !r.success;
            // WebVerifyResult
            const web = r as WebVerifyResult;
            return web.failed > 0;
          },
        }
      );
    } else {
      result = await executeTarget(target);
    }

    const duration = Date.now() - targetStart;
    const { success, message } = extractSuccessAndMessage(target, result);

    // Merge any extracted HTTP variables into context for subsequent targets
    mergeExtractedIntoContext(result, context);

    results.push({
      name: target.name,
      type: target.type,
      success,
      duration,
      message,
    });
  }

  const suiteDuration = Date.now() - suiteStart;

  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;

  // Generate report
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
  };
}
