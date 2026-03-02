import { describe, it, expect } from 'vitest';
import { evaluateCondition } from './condition-evaluator.js';

describe('evaluateCondition', () => {
  describe('== operator', () => {
    it('returns true when values are equal', () => {
      const ctx = new Map([['status', 'ok']]);
      expect(evaluateCondition("{{status}} == 'ok'", ctx)).toBe(true);
    });

    it('returns false when values differ', () => {
      const ctx = new Map([['status', 'fail']]);
      expect(evaluateCondition("{{status}} == 'ok'", ctx)).toBe(false);
    });

    it('compares literal strings without variables', () => {
      const ctx = new Map<string, string>();
      expect(evaluateCondition("'a' == 'a'", ctx)).toBe(true);
    });
  });

  describe('!= operator', () => {
    it('returns true when values differ', () => {
      const ctx = new Map([['x', 'foo']]);
      expect(evaluateCondition("{{x}} != 'bar'", ctx)).toBe(true);
    });

    it('returns false when values are equal', () => {
      const ctx = new Map([['x', 'foo']]);
      expect(evaluateCondition("{{x}} != 'foo'", ctx)).toBe(false);
    });
  });

  describe('> operator', () => {
    it('returns true for numeric greater-than', () => {
      const ctx = new Map([['count', '10']]);
      expect(evaluateCondition('{{count}} > 5', ctx)).toBe(true);
    });

    it('returns false when left is less than right', () => {
      const ctx = new Map([['count', '3']]);
      expect(evaluateCondition('{{count}} > 5', ctx)).toBe(false);
    });

    it('falls back to lexicographic comparison for NaN', () => {
      const ctx = new Map([['val', 'b']]);
      expect(evaluateCondition("{{val}} > 'a'", ctx)).toBe(true);
    });
  });

  describe('< operator', () => {
    it('returns true for numeric less-than', () => {
      const ctx = new Map([['count', '3']]);
      expect(evaluateCondition('{{count}} < 5', ctx)).toBe(true);
    });

    it('returns false when left is greater than right', () => {
      const ctx = new Map([['count', '10']]);
      expect(evaluateCondition('{{count}} < 5', ctx)).toBe(false);
    });
  });

  describe('>= operator', () => {
    it('returns true when left equals right', () => {
      const ctx = new Map([['n', '5']]);
      expect(evaluateCondition('{{n}} >= 5', ctx)).toBe(true);
    });

    it('returns true when left is greater', () => {
      const ctx = new Map([['n', '6']]);
      expect(evaluateCondition('{{n}} >= 5', ctx)).toBe(true);
    });

    it('returns false when left is less', () => {
      const ctx = new Map([['n', '4']]);
      expect(evaluateCondition('{{n}} >= 5', ctx)).toBe(false);
    });
  });

  describe('<= operator', () => {
    it('returns true when left equals right', () => {
      const ctx = new Map([['n', '5']]);
      expect(evaluateCondition('{{n}} <= 5', ctx)).toBe(true);
    });

    it('returns true when left is less', () => {
      const ctx = new Map([['n', '4']]);
      expect(evaluateCondition('{{n}} <= 5', ctx)).toBe(true);
    });

    it('returns false when left is greater', () => {
      const ctx = new Map([['n', '6']]);
      expect(evaluateCondition('{{n}} <= 5', ctx)).toBe(false);
    });
  });

  describe('contains operator', () => {
    it('returns true when left contains right', () => {
      const ctx = new Map([['tags', 'admin,user,guest']]);
      expect(evaluateCondition("{{tags}} contains 'admin'", ctx)).toBe(true);
    });

    it('returns false when left does not contain right', () => {
      const ctx = new Map([['tags', 'user,guest']]);
      expect(evaluateCondition("{{tags}} contains 'admin'", ctx)).toBe(false);
    });
  });

  describe('not_contains operator', () => {
    it('returns true when left does not contain right', () => {
      const ctx = new Map([['tags', 'user,guest']]);
      expect(evaluateCondition("{{tags}} not_contains 'admin'", ctx)).toBe(true);
    });

    it('returns false when left contains right', () => {
      const ctx = new Map([['tags', 'admin,user']]);
      expect(evaluateCondition("{{tags}} not_contains 'admin'", ctx)).toBe(false);
    });
  });

  describe('missing variables', () => {
    it('preserves {{key}} placeholder when variable is not in context', () => {
      const ctx = new Map<string, string>();
      // The unresolved placeholder does not equal 'ok'
      expect(evaluateCondition("{{missing}} == 'ok'", ctx)).toBe(false);
    });
  });

  describe('quoted string values', () => {
    it('strips single quotes from right-hand side', () => {
      const ctx = new Map([['env', 'production']]);
      expect(evaluateCondition("{{env}} == 'production'", ctx)).toBe(true);
    });

    it('strips double quotes from right-hand side', () => {
      const ctx = new Map([['env', 'production']]);
      expect(evaluateCondition('{{env}} == "production"', ctx)).toBe(true);
    });
  });

  describe('numeric vs string edge cases', () => {
    it('compares integer strings numerically with > operator', () => {
      const ctx = new Map([['a', '10']]);
      // numerically 10 > 9, lexicographically "10" < "9"
      expect(evaluateCondition('{{a}} > 9', ctx)).toBe(true);
    });

    it('handles zero correctly', () => {
      const ctx = new Map([['n', '0']]);
      expect(evaluateCondition('{{n}} == 0', ctx)).toBe(true);
    });
  });

  describe('invalid conditions', () => {
    it('throws an error for malformed condition expression', () => {
      const ctx = new Map<string, string>();
      expect(() => evaluateCondition('not a valid condition', ctx)).toThrow('Invalid condition expression');
    });
  });
});
