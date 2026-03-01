// Web verification action types
export type WebActionType = 'navigate' | 'click' | 'fill' | 'screenshot' | 'check_text' | 'check_visible' | 'wait';

export interface WebAction {
  type: WebActionType;
  url?: string;          // for navigate
  selector?: string;     // for click, fill, check_text, check_visible, wait
  value?: string;        // for fill
  expected?: string;     // for check_text
  name?: string;         // for screenshot
  timeout?: number;      // for wait (ms)
}

export interface WebVerifyParams {
  url: string;
  actions: WebAction[];
}

export interface ActionResult {
  action: WebAction;
  success: boolean;
  message: string;
  screenshotPath?: string;
  duration: number;
}

export interface WebVerifyResult {
  url: string;
  results: ActionResult[];
  totalActions: number;
  passed: number;
  failed: number;
}

// HTTP verification types
export interface HttpAssertions {
  status?: number;
  headers?: Record<string, string>;
  json?: Record<string, unknown>;
  body_contains?: string;
}

export interface AssertionDetail {
  path: string;
  expected: unknown;
  actual: unknown;
  passed: boolean;
}

export interface HttpVerifyParams {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
  assert?: HttpAssertions;
  extract?: Record<string, string>;
  retries?: number;
  retry_delay?: number;
}

export interface HttpVerifyResult {
  method: string;
  url: string;
  status: number | null;
  duration: number;
  success: boolean;
  message: string;
  assertions: AssertionDetail[];
  extracted: Record<string, unknown>;
  body?: string;
  headers?: Record<string, string>;
}

// Local verification types
export interface LocalVerifyParams {
  command: string;
  expected_exit_code?: number;
  expected_output?: string;
  timeout?: number;
  cwd?: string;
}

export interface LocalVerifyResult {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  duration: number;
  success: boolean;
  message: string;
}

// Report types
export interface ReportParams {
  title: string;
  results: unknown[];
  output_path?: string;
}

// Config types
export interface ConfigTarget {
  type: 'web' | 'local' | 'http';
  name: string;
  // web fields
  url?: string;
  actions?: WebAction[];
  // local fields
  command?: string;
  expected_exit_code?: number;
  expected_output?: string;
  timeout?: number;
  cwd?: string;
  // http fields
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  assert?: HttpAssertions;
  extract?: Record<string, string>;
  // retry config
  retries?: number;
  retry_delay?: number;
}

export interface Config {
  name: string;
  targets: ConfigTarget[];
}

// Suite execution result
export interface SuiteTargetResult {
  name: string;
  type: string;
  success: boolean;
  duration: number;
  message: string;
}

export interface SuiteResult {
  name: string;
  totalTargets: number;
  passed: number;
  failed: number;
  duration: number;
  results: SuiteTargetResult[];
  reportPath: string;
  context: Record<string, string>;
}
