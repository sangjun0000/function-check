const _store = new Map<string, unknown>();

export function setVariable(key: string, value: unknown): void {
  _store.set(key, value);
}

export function getVariable(key: string): unknown | undefined {
  return _store.get(key);
}

export function getAllVariables(): Map<string, unknown> {
  return _store;
}

export function clearVariables(): void {
  _store.clear();
}

export function mergeVariables(vars: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(vars)) {
    _store.set(key, value);
  }
}
