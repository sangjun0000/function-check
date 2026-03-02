/**
 * Evaluates simple boolean conditions against a variable context.
 *
 * Supported format: `{{variable}} <operator> <value>`
 * Supported operators: ==, !=, >, <, >=, <=, contains, not_contains
 *
 * Examples:
 *   `{{status}} == 'failed'`
 *   `{{user_count}} > 0`
 *   `{{tags}} contains 'admin'`
 */

const VARIABLE_PATTERN = /\{\{(\w+)\}\}/g;

type Operator = '==' | '!=' | '>=' | '<=' | '>' | '<' | 'contains' | 'not_contains';

interface ParsedCondition {
  left: string;
  operator: Operator;
  right: string;
}

function resolveVariables(expr: string, context: Map<string, string>): string {
  return expr.replace(VARIABLE_PATTERN, (_match, key: string) => {
    return context.has(key) ? (context.get(key) as string) : `{{${key}}}`;
  });
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseCondition(condition: string): ParsedCondition {
  // Order matters: check multi-char operators before single-char ones
  const operators: Operator[] = ['==', '!=', '>=', '<=', '>', '<', 'contains', 'not_contains'];

  for (const op of operators) {
    // For word operators, ensure they are surrounded by whitespace
    const pattern =
      op === 'contains' || op === 'not_contains'
        ? new RegExp(`^(.+?)\\s+${op}\\s+(.+)$`)
        : new RegExp(`^(.+?)\\s*${op.replace(/[<>=!]/g, (c) => `\\${c}`)}\\s*(.+)$`);

    const match = condition.match(pattern);
    if (match) {
      return {
        left: match[1].trim(),
        operator: op,
        right: match[2].trim(),
      };
    }
  }

  throw new Error(`Invalid condition expression: "${condition}"`);
}

function compareValues(left: string, operator: Operator, right: string): boolean {
  switch (operator) {
    case '==':
      return left === right;
    case '!=':
      return left !== right;
    case 'contains':
      return left.includes(right);
    case 'not_contains':
      return !left.includes(right);
    case '>':
    case '<':
    case '>=':
    case '<=': {
      const leftNum = parseFloat(left);
      const rightNum = parseFloat(right);
      if (isNaN(leftNum) || isNaN(rightNum)) {
        // NOTE: when either value is non-numeric (including when both are NaN),
        // comparison falls back to lexicographic string ordering. This is
        // intentional but can produce surprising results for mixed inputs
        // (e.g., "10" > "9" is false lexicographically). Use string == / !=
        // operators for non-numeric comparisons to avoid this behavior.
        if (operator === '>') return left > right;
        if (operator === '<') return left < right;
        if (operator === '>=') return left >= right;
        return left <= right;
      }
      if (operator === '>') return leftNum > rightNum;
      if (operator === '<') return leftNum < rightNum;
      if (operator === '>=') return leftNum >= rightNum;
      return leftNum <= rightNum;
    }
  }
}

/**
 * Evaluates a condition string against the given context.
 * Returns true if the condition passes, false otherwise.
 * Throws if the condition expression is malformed.
 */
export function evaluateCondition(condition: string, context: Map<string, string>): boolean {
  const { left, operator, right } = parseCondition(condition);

  const resolvedLeft = stripQuotes(resolveVariables(left, context));
  const resolvedRight = stripQuotes(resolveVariables(right, context));

  return compareValues(resolvedLeft, operator, resolvedRight);
}
