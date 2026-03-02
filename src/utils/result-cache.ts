import { mkdir, writeFile, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CacheEntry, ResultDiff, RegressionInfo, SuiteTargetResult } from '../types.js';
import { defaultConfig } from './config.js';

function isSuiteTargetResult(item: unknown): item is SuiteTargetResult {
  return (
    typeof item === 'object' &&
    item !== null &&
    'name' in item &&
    'type' in item &&
    'success' in item &&
    'duration' in item &&
    'message' in item
  );
}

export async function saveResult(suiteId: string, results: unknown[]): Promise<void> {
  const dir = join(defaultConfig.cacheDir, suiteId);
  await mkdir(dir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').split('Z')[0];
  const entry: CacheEntry = {
    suiteId,
    timestamp: new Date().toISOString(),
    results,
  };

  const filePath = join(dir, `${timestamp}.json`);
  await writeFile(filePath, JSON.stringify(entry, null, 2), 'utf-8');
}

export async function loadPreviousResult(suiteId: string): Promise<CacheEntry | null> {
  const dir = join(defaultConfig.cacheDir, suiteId);
  try {
    const files = await readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json')).sort();
    if (jsonFiles.length === 0) return null;

    const latest = jsonFiles[jsonFiles.length - 1];
    const content = await readFile(join(dir, latest), 'utf-8');
    return JSON.parse(content) as CacheEntry;
  } catch {
    return null;
  }
}

export function compareResults(previous: CacheEntry, current: SuiteTargetResult[]): ResultDiff {
  const prevResults = previous.results.filter(isSuiteTargetResult);
  const prevMap = new Map<string, SuiteTargetResult>();
  for (const r of prevResults) {
    prevMap.set(r.name, r);
  }

  const currentMap = new Map<string, SuiteTargetResult>();
  for (const r of current) {
    currentMap.set(r.name, r);
  }

  const newFailures: SuiteTargetResult[] = [];
  const fixedTests: SuiteTargetResult[] = [];
  const regressions: RegressionInfo[] = [];
  const unchanged: SuiteTargetResult[] = [];

  for (const curr of current) {
    const prev = prevMap.get(curr.name);

    if (!prev) {
      // New target — only track if it failed
      if (!curr.success) {
        newFailures.push(curr);
      }
      continue;
    }

    if (!prev.success && curr.success) {
      fixedTests.push(curr);
    } else if (prev.success && !curr.success) {
      newFailures.push(curr);
      regressions.push({
        name: curr.name,
        type: curr.type,
        previousMessage: prev.message,
        currentMessage: curr.message,
      });
    } else {
      unchanged.push(curr);
    }
  }

  return {
    newFailures,
    fixedTests,
    regressions,
    unchanged,
    previousTimestamp: previous.timestamp,
  };
}
