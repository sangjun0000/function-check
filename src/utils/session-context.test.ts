import { describe, it, expect, beforeEach } from 'vitest';
import {
  setVariable,
  getVariable,
  getAllVariables,
  clearVariables,
  mergeVariables,
} from './session-context.js';

describe('session-context', () => {
  beforeEach(() => {
    clearVariables();
  });

  describe('setVariable / getVariable', () => {
    it('stores and retrieves a string value', () => {
      setVariable('key', 'value');
      expect(getVariable('key')).toBe('value');
    });

    it('stores and retrieves a number value', () => {
      setVariable('num', 42);
      expect(getVariable('num')).toBe(42);
    });

    it('stores and retrieves an object value', () => {
      const obj = { a: 1 };
      setVariable('obj', obj);
      expect(getVariable('obj')).toEqual({ a: 1 });
    });

    it('returns undefined for an unknown key', () => {
      expect(getVariable('nonexistent')).toBeUndefined();
    });

    it('overwrites an existing value', () => {
      setVariable('k', 'first');
      setVariable('k', 'second');
      expect(getVariable('k')).toBe('second');
    });
  });

  describe('getAllVariables', () => {
    it('returns an empty map when no variables are set', () => {
      expect(getAllVariables().size).toBe(0);
    });

    it('returns all set variables', () => {
      setVariable('a', 1);
      setVariable('b', 2);
      const all = getAllVariables();
      expect(all.get('a')).toBe(1);
      expect(all.get('b')).toBe(2);
      expect(all.size).toBe(2);
    });
  });

  describe('clearVariables', () => {
    it('removes all stored variables', () => {
      setVariable('x', 'something');
      clearVariables();
      expect(getAllVariables().size).toBe(0);
    });

    it('makes previously set variables unretrievable', () => {
      setVariable('x', 'something');
      clearVariables();
      expect(getVariable('x')).toBeUndefined();
    });
  });

  describe('mergeVariables', () => {
    it('adds all keys from the provided record', () => {
      mergeVariables({ a: 'alpha', b: 'beta' });
      expect(getVariable('a')).toBe('alpha');
      expect(getVariable('b')).toBe('beta');
    });

    it('overwrites existing keys when merging', () => {
      setVariable('x', 'old');
      mergeVariables({ x: 'new' });
      expect(getVariable('x')).toBe('new');
    });

    it('does not remove keys not present in the merged record', () => {
      setVariable('existing', 'stays');
      mergeVariables({ other: 'value' });
      expect(getVariable('existing')).toBe('stays');
    });

    it('handles empty record without error', () => {
      setVariable('k', 'v');
      mergeVariables({});
      expect(getVariable('k')).toBe('v');
    });
  });
});
