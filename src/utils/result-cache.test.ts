import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readdir: vi.fn(),
  readFile: vi.fn(),
}));

import { mkdir, writeFile, readdir, readFile } from 'node:fs/promises';
import { saveResult, loadPreviousResult, compareResults } from './result-cache.js';
import type { CacheEntry, SuiteTargetResult } from '../types.js';

const mockMkdir = vi.mocked(mkdir);
const mockWriteFile = vi.mocked(writeFile);
const mockReaddir = vi.mocked(readdir);
const mockReadFile = vi.mocked(readFile);

function makeTarget(overrides: Partial<SuiteTargetResult> = {}): SuiteTargetResult {
  return {
    name: 'test-target',
    type: 'local',
    success: true,
    skipped: false,
    duration: 100,
    message: 'ok',
    ...overrides,
  };
}

describe('saveResult', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates the cache directory for the suite', async () => {
    await saveResult('my-suite', []);
    expect(mockMkdir).toHaveBeenCalledWith(
      expect.stringContaining('my-suite'),
      { recursive: true }
    );
  });

  it('writes a JSON file with suite id and results', async () => {
    const results = [makeTarget()];
    await saveResult('my-suite', results);
    expect(mockWriteFile).toHaveBeenCalledOnce();
    const [, content] = mockWriteFile.mock.calls[0];
    const parsed = JSON.parse(content as string);
    expect(parsed.suiteId).toBe('my-suite');
    expect(parsed.results).toEqual(results);
    expect(parsed.timestamp).toBeDefined();
  });

  it('writes a .json file path', async () => {
    await saveResult('suite', []);
    const [filePath] = mockWriteFile.mock.calls[0];
    expect(String(filePath)).toMatch(/\.json$/);
  });
});

describe('loadPreviousResult', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns null when directory has no json files', async () => {
    mockReaddir.mockResolvedValue([] as never);
    const result = await loadPreviousResult('empty-suite');
    expect(result).toBeNull();
  });

  it('returns null when readdir throws (directory does not exist)', async () => {
    mockReaddir.mockRejectedValue(new Error('ENOENT') as never);
    const result = await loadPreviousResult('missing-suite');
    expect(result).toBeNull();
  });

  it('loads the last (lexicographically latest) json file', async () => {
    mockReaddir.mockResolvedValue(['2024-01-01.json', '2024-01-02.json'] as never);
    const entry: CacheEntry = { suiteId: 'suite', timestamp: '2024-01-02', results: [] };
    mockReadFile.mockResolvedValue(JSON.stringify(entry) as never);

    const result = await loadPreviousResult('suite');
    expect(result).toEqual(entry);

    const [calledPath] = mockReadFile.mock.calls[0];
    expect(String(calledPath)).toContain('2024-01-02.json');
  });

  it('returns null when readFile throws', async () => {
    mockReaddir.mockResolvedValue(['file.json'] as never);
    mockReadFile.mockRejectedValue(new Error('read error') as never);
    const result = await loadPreviousResult('suite');
    expect(result).toBeNull();
  });

  it('ignores non-json files when sorting', async () => {
    mockReaddir.mockResolvedValue(['README.md', 'result.json'] as never);
    const entry: CacheEntry = { suiteId: 'suite', timestamp: 'now', results: [] };
    mockReadFile.mockResolvedValue(JSON.stringify(entry) as never);
    await loadPreviousResult('suite');
    const [calledPath] = mockReadFile.mock.calls[0];
    expect(String(calledPath)).toContain('result.json');
  });
});

describe('compareResults', () => {
  const previous: CacheEntry = {
    suiteId: 'suite',
    timestamp: '2024-01-01T00:00:00Z',
    results: [],
  };

  it('detects a new failure (target not in previous, now failing)', () => {
    const prev: CacheEntry = { ...previous, results: [] };
    const curr = [makeTarget({ name: 'brand-new', success: false })];
    const diff = compareResults(prev, curr);
    expect(diff.newFailures).toHaveLength(1);
    expect(diff.newFailures[0].name).toBe('brand-new');
  });

  it('does NOT add a new-but-passing target to newFailures', () => {
    const prev: CacheEntry = { ...previous, results: [] };
    const curr = [makeTarget({ name: 'brand-new', success: true })];
    const diff = compareResults(prev, curr);
    expect(diff.newFailures).toHaveLength(0);
  });

  it('detects a regression (previously passing, now failing)', () => {
    const prevTarget = makeTarget({ name: 't1', success: true });
    const prev: CacheEntry = { ...previous, results: [prevTarget] };
    const curr = [makeTarget({ name: 't1', success: false, message: 'broke' })];
    const diff = compareResults(prev, curr);
    expect(diff.newFailures).toHaveLength(1);
    expect(diff.regressions).toHaveLength(1);
    expect(diff.regressions[0].currentMessage).toBe('broke');
    expect(diff.regressions[0].previousMessage).toBe('ok');
  });

  it('detects a fixed test (previously failing, now passing)', () => {
    const prevTarget = makeTarget({ name: 't1', success: false });
    const prev: CacheEntry = { ...previous, results: [prevTarget] };
    const curr = [makeTarget({ name: 't1', success: true })];
    const diff = compareResults(prev, curr);
    expect(diff.fixedTests).toHaveLength(1);
    expect(diff.fixedTests[0].name).toBe('t1');
  });

  it('classifies unchanged targets correctly', () => {
    const prevTarget = makeTarget({ name: 't1', success: true });
    const prev: CacheEntry = { ...previous, results: [prevTarget] };
    const curr = [makeTarget({ name: 't1', success: true })];
    const diff = compareResults(prev, curr);
    expect(diff.unchanged).toHaveLength(1);
    expect(diff.newFailures).toHaveLength(0);
    expect(diff.fixedTests).toHaveLength(0);
  });

  it('returns the previousTimestamp from the cache entry', () => {
    const prev: CacheEntry = { ...previous, timestamp: '2024-06-15T10:00:00Z', results: [] };
    const diff = compareResults(prev, []);
    expect(diff.previousTimestamp).toBe('2024-06-15T10:00:00Z');
  });

  it('handles empty previous and current results', () => {
    const prev: CacheEntry = { ...previous, results: [] };
    const diff = compareResults(prev, []);
    expect(diff.newFailures).toHaveLength(0);
    expect(diff.fixedTests).toHaveLength(0);
    expect(diff.regressions).toHaveLength(0);
    expect(diff.unchanged).toHaveLength(0);
  });

  it('ignores previous results that are not SuiteTargetResult shape', () => {
    const prev: CacheEntry = {
      ...previous,
      results: [{ garbage: true }, { name: 't1', type: 'local', success: true, duration: 10, message: 'ok', skipped: false }],
    };
    const curr = [makeTarget({ name: 't1', success: false })];
    const diff = compareResults(prev, curr);
    // The valid previous result was passing, now failing → regression
    expect(diff.regressions).toHaveLength(1);
  });
});
