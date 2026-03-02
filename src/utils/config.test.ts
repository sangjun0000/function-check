import { describe, it, expect } from 'vitest';
import { defaultConfig } from './config.js';
import type { ServerConfig } from './config.js';

describe('defaultConfig', () => {
  it('has screenshotsDir set to "screenshots"', () => {
    expect(defaultConfig.screenshotsDir).toBe('screenshots');
  });

  it('has cacheDir set to ".function-check/cache"', () => {
    expect(defaultConfig.cacheDir).toBe('.function-check/cache');
  });

  it('has sessionIdleTimeoutMs set to 300000 (5 minutes)', () => {
    expect(defaultConfig.sessionIdleTimeoutMs).toBe(300000);
  });

  it('has defaultHttpTimeoutMs set to 30000 (30 seconds)', () => {
    expect(defaultConfig.defaultHttpTimeoutMs).toBe(30000);
  });

  it('has maxBrowserInstances set to 5', () => {
    expect(defaultConfig.maxBrowserInstances).toBe(5);
  });

  it('has reportsDir set to "reports"', () => {
    expect(defaultConfig.reportsDir).toBe('reports');
  });

  it('satisfies the ServerConfig interface shape', () => {
    const config: ServerConfig = defaultConfig;
    expect(typeof config.screenshotsDir).toBe('string');
    expect(typeof config.cacheDir).toBe('string');
    expect(typeof config.sessionIdleTimeoutMs).toBe('number');
    expect(typeof config.defaultHttpTimeoutMs).toBe('number');
    expect(typeof config.maxBrowserInstances).toBe('number');
    expect(typeof config.reportsDir).toBe('string');
  });
});
