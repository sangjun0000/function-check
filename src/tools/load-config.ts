import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import type { Config, ConfigTarget, WebAction } from '../types.js';

function isWebAction(obj: unknown): obj is WebAction {
  return typeof obj === 'object' && obj !== null && typeof (obj as Record<string, unknown>).type === 'string';
}

function isConfigTarget(obj: unknown): obj is ConfigTarget {
  if (typeof obj !== 'object' || obj === null) return false;
  const t = obj as Record<string, unknown>;
  if (t.type !== 'web' && t.type !== 'local' && t.type !== 'http') return false;
  if (typeof t.name !== 'string') return false;
  if (t.actions !== undefined && (!Array.isArray(t.actions) || !t.actions.every(isWebAction))) return false;
  // orchestration fields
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

/**
 * Detects circular dependencies using DFS.
 * Returns the cycle path as a string if one is found, null otherwise.
 */
function detectCircularDependencies(targets: ConfigTarget[]): string | null {
  const nameSet = new Set(targets.map((t) => t.name));
  const depMap = new Map<string, string[]>();
  for (const t of targets) {
    depMap.set(t.name, t.depends_on ?? []);
  }

  // Validate that all depends_on references exist
  for (const t of targets) {
    for (const dep of t.depends_on ?? []) {
      if (!nameSet.has(dep)) {
        throw new Error(`Target "${t.name}" depends_on unknown target "${dep}"`);
      }
    }
  }

  // DFS cycle detection
  const WHITE = 0; // unvisited
  const GRAY = 1;  // in-progress (on stack)
  const BLACK = 2; // done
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
        // Found cycle — build the cycle portion of the path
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

export async function loadConfig(config_path: string): Promise<Config> {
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

  // Validate no circular dependencies
  const cycle = detectCircularDependencies(parsed.targets);
  if (cycle !== null) {
    throw new Error(`Circular dependency detected in config: ${cycle}`);
  }

  return parsed;
}
