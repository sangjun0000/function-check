import { describe, it, expect } from 'vitest';
import { substituteVariables } from './variables.js';

describe('substituteVariables', () => {
  describe('string substitution', () => {
    it('replaces a single variable in a string', () => {
      const ctx = new Map([['name', 'World']]);
      expect(substituteVariables('Hello {{name}}', ctx)).toBe('Hello World');
    });

    it('replaces multiple variables in one string', () => {
      const ctx = new Map([['first', 'John'], ['last', 'Doe']]);
      expect(substituteVariables('{{first}} {{last}}', ctx)).toBe('John Doe');
    });

    it('preserves {{key}} when variable is missing', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables('Hello {{missing}}', ctx)).toBe('Hello {{missing}}');
    });

    it('returns raw value (not stringified) for exact match pattern', () => {
      const ctx = new Map([['count', '42']]);
      expect(substituteVariables('{{count}}', ctx)).toBe('42');
    });

    it('preserves exact-match placeholder when variable missing', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables('{{missing}}', ctx)).toBe('{{missing}}');
    });

    it('replaces variable within longer template string', () => {
      const ctx = new Map([['url', 'http://example.com']]);
      expect(substituteVariables('Base URL: {{url}}/path', ctx)).toBe('Base URL: http://example.com/path');
    });

    it('handles repeated variable in the same string', () => {
      const ctx = new Map([['x', 'foo']]);
      expect(substituteVariables('{{x}}-{{x}}', ctx)).toBe('foo-foo');
    });
  });

  describe('object substitution', () => {
    it('recursively substitutes in object values', () => {
      const ctx = new Map([['host', 'localhost']]);
      const obj = { url: 'http://{{host}}:3000', name: 'test' };
      expect(substituteVariables(obj, ctx)).toEqual({ url: 'http://localhost:3000', name: 'test' });
    });

    it('handles nested objects', () => {
      const ctx = new Map([['token', 'abc123']]);
      const obj = { headers: { Authorization: 'Bearer {{token}}' } };
      expect(substituteVariables(obj, ctx)).toEqual({ headers: { Authorization: 'Bearer abc123' } });
    });

    it('passes null through unchanged', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables(null, ctx)).toBeNull();
    });
  });

  describe('array substitution', () => {
    it('substitutes variables in each array element', () => {
      const ctx = new Map([['item', 'value']]);
      expect(substituteVariables(['{{item}}', 'literal'], ctx)).toEqual(['value', 'literal']);
    });

    it('handles nested arrays', () => {
      const ctx = new Map([['v', 'x']]);
      expect(substituteVariables([['{{v}}'], ['{{v}}']], ctx)).toEqual([['x'], ['x']]);
    });
  });

  describe('primitives pass-through', () => {
    it('passes numbers through unchanged', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables(42, ctx)).toBe(42);
    });

    it('passes booleans through unchanged', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables(true, ctx)).toBe(true);
    });

    it('passes undefined through unchanged', () => {
      const ctx = new Map<string, string>();
      expect(substituteVariables(undefined, ctx)).toBeUndefined();
    });
  });

  describe('nested template in objects', () => {
    it('substitutes in array inside object', () => {
      const ctx = new Map([['env', 'prod']]);
      const obj = { envs: ['{{env}}', 'staging'] };
      expect(substituteVariables(obj, ctx)).toEqual({ envs: ['prod', 'staging'] });
    });
  });
});
