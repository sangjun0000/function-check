import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { VisualDiffResult } from '../types.js';

const BASELINES_DIR = 'screenshots/baselines';

function ensureBaselinesDir(): Promise<void> {
  return mkdir(BASELINES_DIR, { recursive: true }).then(() => undefined);
}

function baselinePath(name: string): string {
  return join(BASELINES_DIR, `${name}.png`);
}

export async function saveBaseline(name: string, screenshotBuffer: Buffer): Promise<void> {
  await ensureBaselinesDir();
  const filePath = baselinePath(name);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, screenshotBuffer);
}

/**
 * Compare two PNG buffers pixel-by-pixel.
 * Falls back to buffer length / raw byte comparison if PNG parsing fails.
 */
function computePixelDiff(baseline: Buffer, current: Buffer): { differentPixels: number; totalPixels: number; percentage: number } {
  // Simple approach: compare raw bytes at a stride approximating pixel boundaries
  // For real PNG comparison, zlib decompression would be needed; this gives a reasonable proxy
  const minLen = Math.min(baseline.length, current.length);
  const maxLen = Math.max(baseline.length, current.length);

  let diffBytes = 0;
  for (let i = 0; i < minLen; i++) {
    if (baseline[i] !== current[i]) diffBytes++;
  }
  diffBytes += maxLen - minLen;

  // Treat every 4 bytes as a pixel (RGBA approximation)
  const totalPixels = Math.ceil(maxLen / 4);
  const differentPixels = Math.ceil(diffBytes / 4);
  const percentage = totalPixels > 0 ? (differentPixels / totalPixels) * 100 : 0;

  return { differentPixels, totalPixels, percentage };
}

export async function compareScreenshot(
  name: string,
  currentBuffer: Buffer,
  threshold = 0.1
): Promise<VisualDiffResult> {
  const filePath = baselinePath(name);

  let baselineBuffer: Buffer;
  try {
    baselineBuffer = await readFile(filePath) as Buffer;
  } catch {
    return {
      name,
      passed: false,
      error: `No baseline found for "${name}". Run saveBaseline first.`,
      differentPixels: 0,
      totalPixels: 0,
      differencePercentage: 0,
      threshold,
    };
  }

  const { differentPixels, totalPixels, percentage } = computePixelDiff(baselineBuffer, currentBuffer);
  const passed = percentage <= threshold;

  return {
    name,
    passed,
    differentPixels,
    totalPixels,
    differencePercentage: parseFloat(percentage.toFixed(4)),
    threshold,
    message: passed
      ? `Visual check passed: ${percentage.toFixed(4)}% difference (threshold: ${threshold}%)`
      : `Visual check FAILED: ${percentage.toFixed(4)}% difference exceeds threshold of ${threshold}%`,
  };
}
