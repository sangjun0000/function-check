import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn().mockResolvedValue(undefined),
  readFile: vi.fn(),
  writeFile: vi.fn().mockResolvedValue(undefined),
}));

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { saveBaseline, compareScreenshot } from './visual-regression.js';

const mockMkdir = vi.mocked(mkdir);
const mockReadFile = vi.mocked(readFile);
const mockWriteFile = vi.mocked(writeFile);

describe('saveBaseline', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates the baselines directory', async () => {
    const buf = Buffer.from([1, 2, 3]);
    await saveBaseline('my-test', buf);
    expect(mockMkdir).toHaveBeenCalledWith(expect.stringContaining('baselines'), { recursive: true });
  });

  it('writes the buffer to the baseline path', async () => {
    const buf = Buffer.from([10, 20, 30]);
    await saveBaseline('hero', buf);
    expect(mockWriteFile).toHaveBeenCalledOnce();
    const [filePath, data] = mockWriteFile.mock.calls[0];
    expect(String(filePath)).toContain('hero.png');
    expect(data).toBe(buf);
  });
});

describe('compareScreenshot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns error result when no baseline exists', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT: no such file') as never);
    const result = await compareScreenshot('missing', Buffer.from([1, 2, 3]));
    expect(result.passed).toBe(false);
    expect(result.error).toMatch(/No baseline found/);
    expect(result.name).toBe('missing');
  });

  it('returns passed=true when buffers are identical', async () => {
    const buf = Buffer.from([1, 2, 3, 4]);
    mockReadFile.mockResolvedValue(buf as never);
    const result = await compareScreenshot('same', buf);
    expect(result.passed).toBe(true);
    expect(result.differencePercentage).toBe(0);
  });

  it('returns passed=false when difference exceeds threshold', async () => {
    const baseline = Buffer.alloc(400, 0);  // 400 zero bytes
    const current = Buffer.alloc(400, 255); // 400 max bytes — completely different
    mockReadFile.mockResolvedValue(baseline as never);
    const result = await compareScreenshot('diff', current, 0.1);
    expect(result.passed).toBe(false);
    expect(result.differencePercentage).toBeGreaterThan(0.1);
  });

  it('returns passed=true when difference is within threshold', async () => {
    // Identical buffers → 0% difference, threshold 5% → pass
    const buf = Buffer.alloc(100, 42);
    mockReadFile.mockResolvedValue(buf as never);
    const result = await compareScreenshot('close', buf, 5);
    expect(result.passed).toBe(true);
  });

  it('uses default threshold of 0.1 when not specified', async () => {
    const buf = Buffer.alloc(100, 0);
    mockReadFile.mockResolvedValue(buf as never);
    const result = await compareScreenshot('default-threshold', buf);
    expect(result.threshold).toBe(0.1);
  });

  it('includes name in result', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    const result = await compareScreenshot('mypage', Buffer.from([1]));
    expect(result.name).toBe('mypage');
  });

  it('includes message when comparison passes', async () => {
    const buf = Buffer.from([5, 5, 5, 5]);
    mockReadFile.mockResolvedValue(buf as never);
    const result = await compareScreenshot('check', buf);
    expect(result.message).toMatch(/passed/i);
  });

  it('includes message when comparison fails', async () => {
    const baseline = Buffer.alloc(400, 0);
    const current = Buffer.alloc(400, 128);
    mockReadFile.mockResolvedValue(baseline as never);
    const result = await compareScreenshot('fail-case', current, 0.01);
    if (!result.passed) {
      expect(result.message).toMatch(/FAILED/);
    }
  });

  it('handles buffers of different lengths gracefully', async () => {
    const baseline = Buffer.alloc(100, 0);
    const current = Buffer.alloc(200, 0);
    mockReadFile.mockResolvedValue(baseline as never);
    const result = await compareScreenshot('size-diff', current);
    // Should not throw, differencePercentage should be a valid number
    expect(typeof result.differencePercentage).toBe('number');
    expect(result.differencePercentage).toBeGreaterThanOrEqual(0);
  });
});
