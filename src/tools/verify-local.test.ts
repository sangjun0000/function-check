import { describe, it, expect, vi, beforeEach } from 'vitest';

// execAsync is created via promisify(exec) at module load time.
// We mock 'node:child_process' so exec is a vi.fn() that accepts a callback,
// which promisify will wrap into a promise for us.
vi.mock('node:child_process', () => ({
  exec: vi.fn(),
}));

import { exec } from 'node:child_process';
import { verifyLocal } from './verify-local.js';

const mockExec = vi.mocked(exec);

type ExecCallback = (err: Error | null, result: { stdout: string; stderr: string }) => void;

// Make exec call its callback with a success result
function resolveWith(stdout: string, stderr = '') {
  mockExec.mockImplementation((_cmd, _opts, callback) => {
    const cb = (typeof _opts === 'function' ? _opts : callback) as unknown as ExecCallback;
    cb(null, { stdout, stderr });
    return {} as ReturnType<typeof exec>;
  });
}

// Make exec call its callback with an error
function rejectWith(err: Record<string, unknown>, stdout = '', stderr = '') {
  mockExec.mockImplementation((_cmd, _opts, callback) => {
    const cb = (typeof _opts === 'function' ? _opts : callback) as unknown as ExecCallback;
    const error = Object.assign(new Error('exec error'), err, { stdout, stderr });
    cb(error as unknown as Error, { stdout, stderr });
    return {} as ReturnType<typeof exec>;
  });
}

describe('verifyLocal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success when command exits with expected code 0', async () => {
    resolveWith('hello world\n');
    const result = await verifyLocal({ command: 'echo hello world' });
    expect(result.success).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('hello world\n');
    expect(result.message).toContain('exit code 0');
  });

  it('returns failure when exit code does not match expected', async () => {
    rejectWith({ code: 1 });
    const result = await verifyLocal({ command: 'false', expected_exit_code: 0 });
    expect(result.success).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.message).toContain('Exit code mismatch');
    expect(result.message).toContain('expected 0');
    expect(result.message).toContain('got 1');
  });

  it('returns success when non-zero exit code matches expected', async () => {
    rejectWith({ code: 2 });
    const result = await verifyLocal({ command: 'exit 2', expected_exit_code: 2 });
    expect(result.success).toBe(true);
    expect(result.exitCode).toBe(2);
  });

  it('returns failure when expected output not found in stdout', async () => {
    resolveWith('actual output\n');
    const result = await verifyLocal({ command: 'cmd', expected_output: 'missing text' });
    expect(result.success).toBe(false);
    expect(result.message).toContain('Output mismatch');
    expect(result.message).toContain('"missing text"');
  });

  it('returns success when expected output is contained in stdout', async () => {
    resolveWith('hello world goodbye\n');
    const result = await verifyLocal({ command: 'cmd', expected_output: 'world' });
    expect(result.success).toBe(true);
  });

  it('returns both stdout and stderr', async () => {
    resolveWith('out', 'err');
    const result = await verifyLocal({ command: 'cmd' });
    expect(result.stdout).toBe('out');
    expect(result.stderr).toBe('err');
  });

  it('returns failure with timed-out message when killed', async () => {
    rejectWith({ killed: true, signal: 'SIGTERM' });
    const result = await verifyLocal({ command: 'sleep 100', timeout: 100 });
    expect(result.success).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.message).toContain('timed out');
  });

  it('returns failure with command-not-found when ENOENT', async () => {
    rejectWith({ code: 'ENOENT' });
    const result = await verifyLocal({ command: 'nonexistent-cmd' });
    expect(result.success).toBe(false);
    expect(result.exitCode).toBeNull();
    expect(result.message).toContain('Command not found');
  });

  it('returns failure with command-not-found when EACCES', async () => {
    rejectWith({ code: 'EACCES' });
    const result = await verifyLocal({ command: './no-permission.sh' });
    expect(result.success).toBe(false);
    expect(result.message).toContain('Command not found');
  });

  it('attaches failure advice on failure', async () => {
    rejectWith({ code: 1 });
    const result = await verifyLocal({ command: 'fail' });
    expect(result.advice).toBeDefined();
  });

  it('has no advice on success', async () => {
    resolveWith('ok');
    const result = await verifyLocal({ command: 'ok' });
    expect(result.advice).toBeUndefined();
  });

  it('reports the command in result', async () => {
    resolveWith('');
    const result = await verifyLocal({ command: 'my-cmd --flag' });
    expect(result.command).toBe('my-cmd --flag');
  });

  it('records a non-negative duration', async () => {
    resolveWith('');
    const result = await verifyLocal({ command: 'cmd' });
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });
});
