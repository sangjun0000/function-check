import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import type { Config, ConfigTarget, WebAction } from '../types.js';

function isWebAction(obj: unknown): obj is WebAction {
  return typeof obj === 'object' && obj !== null && typeof (obj as Record<string, unknown>).type === 'string';
}

function isConfigTarget(obj: unknown): obj is ConfigTarget {
  if (typeof obj !== 'object' || obj === null) return false;
  const t = obj as Record<string, unknown>;
  if (t.type !== 'web' && t.type !== 'local') return false;
  if (typeof t.name !== 'string') return false;
  if (t.actions !== undefined && (!Array.isArray(t.actions) || !t.actions.every(isWebAction))) return false;
  return true;
}

function isConfig(obj: unknown): obj is Config {
  if (typeof obj !== 'object' || obj === null) return false;
  const c = obj as Record<string, unknown>;
  if (typeof c.name !== 'string') return false;
  if (!Array.isArray(c.targets) || !c.targets.every(isConfigTarget)) return false;
  return true;
}

export async function loadConfig(config_path: string): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(config_path, 'utf-8');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Config file not found or unreadable: ${config_path}\n${message}`);
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(raw);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid YAML in config file: ${config_path}\n${message}`);
  }

  if (!isConfig(parsed)) {
    throw new Error(
      `Config file does not match expected structure. ` +
      `Expected: { name: string, targets: Array<{ type: 'web'|'local', name: string, ... }> }. ` +
      `Got: ${JSON.stringify(parsed, null, 2)}`
    );
  }

  return parsed;
}
