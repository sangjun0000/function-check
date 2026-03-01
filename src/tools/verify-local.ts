import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import type { LocalVerifyParams, LocalVerifyResult } from '../types.js';

const execAsync = promisify(exec);

const DEFAULT_TIMEOUT = 30000;
const DEFAULT_EXIT_CODE = 0;

export async function verifyLocal(params: LocalVerifyParams): Promise<LocalVerifyResult> {
  const {
    command,
    expected_exit_code = DEFAULT_EXIT_CODE,
    expected_output,
    timeout = DEFAULT_TIMEOUT,
    cwd,
  } = params;

  const startTime = Date.now();

  let exitCode: number | null = null;
  let stdout = '';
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
    return {
      command,
      exitCode: null,
      stdout,
      stderr,
      duration,
      success: false,
      message: `Command timed out after ${timeout}ms`,
    };
  }

  if (commandNotFound) {
    return {
      command,
      exitCode: null,
      stdout,
      stderr,
      duration,
      success: false,
      message: `Command not found: ${command}`,
    };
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

  return {
    command,
    exitCode,
    stdout,
    stderr,
    duration,
    success,
    message,
  };
}
