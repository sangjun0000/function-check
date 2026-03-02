import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock filesystem for loadConfig
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  mkdir: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readdir: vi.fn().mockResolvedValue([]),
}));

// Mock heavy dependencies
vi.mock('./verify-local.js', () => ({
  verifyLocal: vi.fn(),
}));
vi.mock('./verify-web.js', () => ({
  verifyWeb: vi.fn(),
}));
vi.mock('./verify-http.js', () => ({
  verifyHttp: vi.fn(),
}));
vi.mock('./generate-report.js', () => ({
  generateReport: vi.fn().mockResolvedValue({ filePath: 'reports/out.md' }),
}));
vi.mock('../utils/result-cache.js', () => ({
  loadPreviousResult: vi.fn().mockResolvedValue(null),
  saveResult: vi.fn().mockResolvedValue(undefined),
  compareResults: vi.fn().mockReturnValue({
    newFailures: [],
    fixedTests: [],
    regressions: [],
    unchanged: [],
  }),
}));

import { readFile } from 'node:fs/promises';
import { verifyLocal } from './verify-local.js';
import { verifyWeb } from './verify-web.js';
import { verifyHttp } from './verify-http.js';
import { generateReport } from './generate-report.js';
import { loadPreviousResult, saveResult, compareResults } from '../utils/result-cache.js';
import { runSuite } from './run-suite.js';
import type { LocalVerifyResult, WebVerifyResult } from '../types.js';

const mockReadFile = vi.mocked(readFile);
const mockVerifyLocal = vi.mocked(verifyLocal);
const mockVerifyWeb = vi.mocked(verifyWeb);
const mockLoadPreviousResult = vi.mocked(loadPreviousResult);
const mockSaveResult = vi.mocked(saveResult);
const mockCompareResults = vi.mocked(compareResults);

function makeLocalResult(success: boolean, message = 'ok'): LocalVerifyResult {
  return {
    command: 'echo test',
    exitCode: success ? 0 : 1,
    stdout: success ? 'test\n' : '',
    stderr: '',
    duration: 50,
    success,
    message,
  };
}

function makeWebResult(success: boolean): WebVerifyResult {
  return {
    url: 'http://example.com',
    results: [],
    totalActions: 1,
    passed: success ? 1 : 0,
    failed: success ? 0 : 1,
  };
}

function yamlConfig(content: string): string {
  return content;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(generateReport).mockResolvedValue({ filePath: 'reports/out.md' } as never);
  mockLoadPreviousResult.mockResolvedValue(null);
  mockSaveResult.mockResolvedValue(undefined);
  mockCompareResults.mockReturnValue({
    newFailures: [],
    fixedTests: [],
    regressions: [],
    unchanged: [],
  });
});

// ---------------------------------------------------------------------------
// Config loading and validation
// ---------------------------------------------------------------------------

describe('runSuite - config loading', () => {
  it('throws when config file does not exist', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    await expect(runSuite({ config_path: 'missing.yaml' })).rejects.toThrow('Config file not found');
  });

  it('throws when config YAML is invalid', async () => {
    mockReadFile.mockResolvedValue('not: valid: yaml: {{{' as never);
    await expect(runSuite({ config_path: 'bad.yaml' })).rejects.toThrow('Invalid YAML');
  });

  it('throws when config is missing required name field', async () => {
    mockReadFile.mockResolvedValue('targets: []' as never);
    await expect(runSuite({ config_path: 'c.yaml' })).rejects.toThrow('Config file does not match');
  });

  it('throws when config has unknown target type', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: test
targets:
  - type: ftp
    name: t1
`) as never);
    await expect(runSuite({ config_path: 'c.yaml' })).rejects.toThrow('Config file does not match');
  });
});

// ---------------------------------------------------------------------------
// Circular dependency detection
// ---------------------------------------------------------------------------

describe('runSuite - circular dependency detection', () => {
  it('throws on direct circular dependency', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: test
targets:
  - type: local
    name: a
    command: echo a
    depends_on: [b]
  - type: local
    name: b
    command: echo b
    depends_on: [a]
`) as never);
    await expect(runSuite({ config_path: 'c.yaml' })).rejects.toThrow('Circular dependency');
  });

  it('throws on unknown depends_on target', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: test
targets:
  - type: local
    name: a
    command: echo a
    depends_on: [unknown]
`) as never);
    await expect(runSuite({ config_path: 'c.yaml' })).rejects.toThrow('unknown target');
  });
});

// ---------------------------------------------------------------------------
// Basic execution
// ---------------------------------------------------------------------------

describe('runSuite - basic execution', () => {
  it('runs a single local target and returns results', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: my-suite
targets:
  - type: local
    name: hello
    command: echo hello
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.name).toBe('my-suite');
    expect(result.results).toHaveLength(1);
    expect(result.passed).toBe(1);
    expect(result.failed).toBe(0);
  });

  it('counts failed targets correctly', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: will-fail
    command: exit 1
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(false, 'exit code mismatch'));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.failed).toBe(1);
    expect(result.passed).toBe(0);
  });

  it('includes reportPath in result', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: t
    command: echo hi
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.reportPath).toBe('reports/out.md');
  });
});

// ---------------------------------------------------------------------------
// DAG topological sort
// ---------------------------------------------------------------------------

describe('runSuite - DAG topological sort', () => {
  it('executes targets in dependency order (B depends on A → A runs first)', async () => {
    const executionOrder: string[] = [];
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: B
    command: echo B
    depends_on: [A]
  - type: local
    name: A
    command: echo A
`) as never);
    mockVerifyLocal.mockImplementation(async (params) => {
      executionOrder.push(params.command);
      return makeLocalResult(true);
    });

    await runSuite({ config_path: 'c.yaml' });
    expect(executionOrder.indexOf('echo A')).toBeLessThan(executionOrder.indexOf('echo B'));
  });

  it('handles diamond dependency (A→B, A→C, B+C→D)', async () => {
    const executionOrder: string[] = [];
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: A
    command: echo A
  - type: local
    name: B
    command: echo B
    depends_on: [A]
  - type: local
    name: C
    command: echo C
    depends_on: [A]
  - type: local
    name: D
    command: echo D
    depends_on: [B, C]
`) as never);
    mockVerifyLocal.mockImplementation(async (params) => {
      executionOrder.push(params.command);
      return makeLocalResult(true);
    });

    await runSuite({ config_path: 'c.yaml' });
    const a = executionOrder.indexOf('echo A');
    const b = executionOrder.indexOf('echo B');
    const c = executionOrder.indexOf('echo C');
    const d = executionOrder.indexOf('echo D');
    expect(a).toBeLessThan(b);
    expect(a).toBeLessThan(c);
    expect(b).toBeLessThan(d);
    expect(c).toBeLessThan(d);
  });
});

// ---------------------------------------------------------------------------
// Conditional execution
// ---------------------------------------------------------------------------

describe('runSuite - conditional execution', () => {
  it('skips a target when skip_if evaluates to true', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: skippable
    command: echo hi
    skip_if: "'skip' == 'skip'"
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].skipped).toBe(true);
    expect(mockVerifyLocal).not.toHaveBeenCalled();
  });

  it('runs a target when skip_if evaluates to false', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: runs
    command: echo hi
    skip_if: "'no' == 'yes'"
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].skipped).toBe(false);
    expect(mockVerifyLocal).toHaveBeenCalled();
  });

  it('skips a target when run_if evaluates to false', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: skipped
    command: echo hi
    run_if: "'no' == 'yes'"
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].skipped).toBe(true);
  });

  it('runs a target when run_if evaluates to true', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: runs
    command: echo hi
    run_if: "'yes' == 'yes'"
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].skipped).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Failure handling modes
// ---------------------------------------------------------------------------

describe('runSuite - failure handling', () => {
  it('aborts suite by default on failure (remaining targets skipped)', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: fail-first
    command: echo fail
  - type: local
    name: should-be-skipped
    command: echo skip
`) as never);
    mockVerifyLocal
      .mockResolvedValueOnce(makeLocalResult(false, 'fail'))
      .mockResolvedValueOnce(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[1].skipped).toBe(true);
    expect(result.results[1].message).toContain('aborted');
    expect(mockVerifyLocal).toHaveBeenCalledTimes(1);
  });

  it('continues execution when on_failure=continue', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: fail-continue
    command: echo fail
    on_failure: continue
  - type: local
    name: runs-anyway
    command: echo runs
`) as never);
    mockVerifyLocal
      .mockResolvedValueOnce(makeLocalResult(false, 'fail'))
      .mockResolvedValueOnce(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].success).toBe(false);
    expect(result.results[1].skipped).toBe(false);
    expect(result.results[1].success).toBe(true);
  });

  it('skips dependency chain when dependency fails', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: dep
    command: echo dep
    on_failure: continue
  - type: local
    name: child
    command: echo child
    depends_on: [dep]
`) as never);
    mockVerifyLocal
      .mockResolvedValueOnce(makeLocalResult(false, 'dep failed'))
      .mockResolvedValueOnce(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[1].skipped).toBe(true);
    expect(result.results[1].message).toContain('dependency failed');
  });
});

// ---------------------------------------------------------------------------
// Variable chaining
// ---------------------------------------------------------------------------

describe('runSuite - variable substitution', () => {
  it('substitutes variables in subsequent targets', async () => {
    vi.mocked(verifyHttp).mockResolvedValue({
      method: 'GET',
      url: 'http://example.com/api',
      status: 200,
      duration: 100,
      success: true,
      message: 'ok',
      assertions: [],
      extracted: { token: 'abc123' },
    } as never);

    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: http
    name: get-token
    url: http://example.com/api
    method: GET
    extract:
      token: $.token
  - type: local
    name: use-token
    command: echo {{token}}
`) as never);
    mockVerifyLocal.mockImplementation(async (params) => {
      return makeLocalResult(true, params.command);
    });

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.context.token).toBe('abc123');
    // The local target should have had its command substituted
    const localCall = mockVerifyLocal.mock.calls[0][0];
    expect(localCall.command).toBe('echo abc123');
  });
});

// ---------------------------------------------------------------------------
// Group parallel execution
// ---------------------------------------------------------------------------

describe('runSuite - group parallel execution', () => {
  it('runs targets in the same group in parallel', async () => {
    const started: string[] = [];
    const completed: string[] = [];

    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: p1
    command: echo p1
    group: parallel-group
  - type: local
    name: p2
    command: echo p2
    group: parallel-group
`) as never);

    mockVerifyLocal.mockImplementation(async (params) => {
      started.push(params.command);
      await new Promise((r) => setTimeout(r, 10));
      completed.push(params.command);
      return makeLocalResult(true);
    });

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results).toHaveLength(2);
    expect(result.passed).toBe(2);
  });

  it('collects results from all group members', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: g1
    command: echo g1
    group: grp
  - type: local
    name: g2
    command: echo g2
    group: grp
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    const result = await runSuite({ config_path: 'c.yaml' });
    const names = result.results.map((r) => r.name);
    expect(names).toContain('g1');
    expect(names).toContain('g2');
  });
});

// ---------------------------------------------------------------------------
// Retry logic
// ---------------------------------------------------------------------------

describe('runSuite - retry logic', () => {
  it('retries a failing target up to the configured count', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: flaky
    command: echo flaky
    retries: 2
    retry_delay: 0
`) as never);
    mockVerifyLocal
      .mockResolvedValueOnce(makeLocalResult(false, 'attempt 1'))
      .mockResolvedValueOnce(makeLocalResult(false, 'attempt 2'))
      .mockResolvedValueOnce(makeLocalResult(true, 'attempt 3 ok'));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].success).toBe(true);
    expect(mockVerifyLocal).toHaveBeenCalledTimes(3);
  });

  it('records final failure after exhausting retries', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: suite
targets:
  - type: local
    name: always-fails
    command: echo fail
    retries: 1
    retry_delay: 0
    on_failure: continue
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(false, 'still failing'));

    const result = await runSuite({ config_path: 'c.yaml' });
    expect(result.results[0].success).toBe(false);
    // Retries=1 means 1 retry (2 total attempts)
    expect(mockVerifyLocal).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// Compare mode
// ---------------------------------------------------------------------------

describe('runSuite - compare mode', () => {
  it('calls saveResult when compare=true', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: compare-suite
targets:
  - type: local
    name: t
    command: echo hi
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));

    await runSuite({ config_path: 'c.yaml', compare: true });
    expect(mockSaveResult).toHaveBeenCalledWith('compare-suite', expect.any(Array));
  });

  it('does not call saveResult when compare is not set', async () => {
    mockReadFile.mockResolvedValue(yamlConfig(`
name: no-compare
targets:
  - type: local
    name: t
    command: echo hi
`) as never);
    mockVerifyLocal.mockResolvedValue(makeLocalResult(true));
    await runSuite({ config_path: 'c.yaml' });
    expect(mockSaveResult).not.toHaveBeenCalled();
  });
});
