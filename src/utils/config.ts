export interface ServerConfig {
  screenshotsDir: string;
  cacheDir: string;
  sessionIdleTimeoutMs: number;
  defaultHttpTimeoutMs: number;
  maxBrowserInstances: number;
  reportsDir: string;
}

export const defaultConfig: ServerConfig = {
  screenshotsDir: 'screenshots',
  cacheDir: '.function-check/cache',
  sessionIdleTimeoutMs: 300000,
  defaultHttpTimeoutMs: 30000,
  maxBrowserInstances: 5,
  reportsDir: 'reports',
};
