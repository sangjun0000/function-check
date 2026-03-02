import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { analyzeFailure } from '../utils/failure-advisor.js';
import { withRetry } from '../utils/retry.js';
import { getAllVariables } from '../utils/session-context.js';
import { substituteVariables } from '../utils/variables.js';
import type { LocalVerifyParams, LocalVerifyResult } from '../types.js';

const execAsync = promisify(exec);

const DEFAULT_TIMEOUT = 30000;
const DEFAULT_EXIT_CODE = 0;

async function runCommand(
  command: string,
  expected_exit_code: number,
  expected_output: string | undefined,
  timeout: number,
  cwd: string | undefined
): Promise<LocalVerifyResult> {
  const startTime = Date.now();

  // eslint-disable-next-line no-useless-assignment
  let exitCode: number | null = null;
  // eslint-disable-next-line no-useless-assignment
  let stdout = '';
  // eslint-disable-next-line no-useless-assignment
  let stderr = '';
  let timedOut = false;
  let commandNotFound = false;

  try {
    const result = await execAsync(command, { encoding: 'utf8' as BufferEncoding, shell: true as unknown as string, timeout, cwd });
    stdout = result.stdout;
    stderr = result.stderr;
    exitCode = 0;
  } catch (err: unknown) {
    const execError = err as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      killed?: boolean;
      signal?: string;
    };

    stdout = execError.stdout ?? '';
    stderr = execError.stderr ?? '';

    if (execError.killed || execError.signal === 'SIGTERM') {
      timedOut = true;
      exitCode = null;
    } else if (
      typeof execError.code === 'string' &&
      (execError.code === 'ENOENT' || execError.code === 'EACCES')
    ) {
      commandNotFound = true;
      exitCode = null;
    } else {
      exitCode = typeof execError.code === 'number' ? execError.code : null;
    }
  }

  const duration = Date.now() - startTime;

  if (timedOut) {
    const result: LocalVerifyResult = {
      command,
      exitCode: null,
      stdout,
      stderr,
      duration,
      success: false,
      message: `Command timed out after ${timeout}ms`,
    };
    result.advice = analyzeFailure(result);
    return result;
  }

  if (commandNotFound) {
    const result: LocalVerifyResult = {
      command,
      exitCode: null,
      stdout,
      stderr,
      duration,
      success: false,
      message: `Command not found: ${command}`,
    };
    result.advice = analyzeFailure(result);
    return result;
  }

  const exitCodeMatch = exitCode === expected_exit_code;
  const outputMatch = expected_output === undefined || stdout.includes(expected_output);
  const success = exitCodeMatch && outputMatch;

  let message: string;
  if (success) {
    message = `Command completed successfully (exit code ${exitCode})`;
  } else if (!exitCodeMatch) {
    message = `Exit code mismatch: expected ${expected_exit_code}, got ${exitCode}`;
  } else {
    message = `Output mismatch: expected output to contain "${expected_output}"`;
  }

  const result: LocalVerifyResult = {
    command,
    exitCode,
    stdout,
    stderr,
    duration,
    success,
    message,
  };

  if (!success) {
    result.advice = analyzeFailure(result);
  }

  return result;
}

export async function verifyLocal(params: LocalVerifyParams): Promise<LocalVerifyResult> {
  const {
    command: rawCommand,
    expected_exit_code = DEFAULT_EXIT_CODE,
    expected_output,
    timeout = DEFAULT_TIMEOUT,
    cwd,
    retries = 0,
    retry_delay = 1000,
  } = params;

  // Apply session context variables via template substitution
  const sessionVars = new Map(
    [...getAllVariables().entries()].map(([k, v]) => [k, String(v)])
  );
  const command = substituteVariables(rawCommand, sessionVars) as string;

  return withRetry(
    () => runCommand(command, expected_exit_code, expected_output, timeout, cwd),
    {
      retries,
      delay: retry_delay,
      // Retry only on non-zero exit code (excludes timeout and command-not-found which are permanent)
      shouldRetry: (r) => !r.success && r.exitCode !== null,
    }
  );
}
