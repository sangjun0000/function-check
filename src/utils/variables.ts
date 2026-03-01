const VARIABLE_PATTERN = /\{\{(\w+)\}\}/g;

/**
 * Recursively walks objects, arrays, and strings, replacing {{key}} placeholders
 * with values from the context map. Missing variables are left as-is (safe for optional vars).
 */
export function substituteVariables(obj: unknown, context: Map<string, string>): unknown {
  if (typeof obj === 'string') {
    return substituteString(obj, context);
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => substituteVariables(item, context));
  }

  if (typeof obj === 'object' && obj !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[key] = substituteVariables(value, context);
    }
    return result;
  }

  // Primitives (number, boolean, null, undefined) pass through unchanged
  return obj;
}

function substituteString(str: string, context: Map<string, string>): string {
  // Check if the entire string is a single variable reference
  const exactMatch = str.match(/^\{\{(\w+)\}\}$/);
  if (exactMatch) {
    const key = exactMatch[1];
    return context.has(key) ? (context.get(key) as string) : str;
  }

  // Otherwise do interpolation — replace all {{key}} occurrences
  return str.replace(VARIABLE_PATTERN, (_match, key: string) => {
    return context.has(key) ? (context.get(key) as string) : `{{${key}}}`;
  });
}
