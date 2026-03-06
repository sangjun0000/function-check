// Discover tool types
export interface DiscoverParams {
  url: string;
  type?: 'web' | 'api';
  depth?: number;
}

export interface DiscoveredField {
  type: string;
  name: string;
  id: string;
  placeholder: string;
  required: boolean;
  label: string;
}

export interface DiscoveredForm {
  selector: string;
  id: string;
  action: string;
  method: string;
  fields: DiscoveredField[];
}

export interface DiscoveredElement {
  selector: string;
  text: string;
  id: string;
  type?: string;
  href?: string;
  role?: string;
}

export interface DiscoveredNavigation {
  selector: string;
  id: string;
  links: { text: string; href: string; selector: string }[];
}

export interface ApiDiscoveryResult {
  path: string;
  methods: string[];
  status: number;
  description: string;
  schema?: unknown;
}

export interface PageMetadata {
  title: string;
  description: string;
  headings: { level: number; text: string }[];
  lang: string;
}

// Feature checklist item — the core output of discover
export interface FeatureChecklistItem {
  id: number;
  feature: string;
  page: string;
  type: 'page_load' | 'form' | 'button' | 'link' | 'interactive' | 'api_endpoint';
  selector?: string;
  status: 'pending' | 'pass' | 'fail' | 'skip';
  error?: string;
  duration?: number;
  details?: Record<string, unknown>;
}

// Discovered page — one page's full discovery result
export interface DiscoveredPage {
  url: string;
  httpStatus: number;
  depth: number;
  forms: DiscoveredForm[];
  buttons: DiscoveredElement[];
  links: DiscoveredElement[];
  inputs: DiscoveredElement[];
  navigation: DiscoveredNavigation[];
  interactiveComponents: DiscoveredElement[];
  metadata: PageMetadata;
  error?: string;
}

export interface DiscoverResult {
  type: 'web' | 'api';
  url: string;
  forms: DiscoveredForm[];
  buttons: DiscoveredElement[];
  links: DiscoveredElement[];
  inputs: DiscoveredElement[];
  navigation: DiscoveredNavigation[];
  interactiveComponents: DiscoveredElement[];
  metadata: PageMetadata;
  endpoints?: ApiDiscoveryResult[];
  // v8: site-wide discovery
  pages?: DiscoveredPage[];
  checklist?: FeatureChecklistItem[];
  totalPages?: number;
  totalFeatures?: number;
}

// Visual regression types
export interface VisualDiffResult {
  name: string;
  passed: boolean;
  differentPixels: number;
  totalPixels: number;
  differencePercentage: number;
  threshold: number;
  message?: string;
  error?: string;
}

// Accessibility audit types
export interface A11yViolation {
  id: string;
  description: string;
  severity: 'critical' | 'serious' | 'moderate' | 'minor';
  selector: string;
  wcag?: string;
}

export interface A11yAuditResult {
  violations: A11yViolation[];
  summary: { critical: number; serious: number; moderate: number; minor: number; total: number };
  ariaSnapshot: string;
  passed: boolean;
}

// Performance metrics types
export interface PerformanceMetrics {
  navigationTiming: {
    domContentLoaded: number;
    load: number;
    ttfb: number;
  };
  coreWebVitals: {
    lcp: number | null;
    cls: number | null;
  };
  resources: {
    count: number;
    totalSizeBytes: number;
  };
  longTasksCount: number;
}

// WebSocket verification types
export interface WsVerifyParams {
  url: string;
  messages?: { send: string; expect?: string; timeout?: number }[];
  headers?: Record<string, string>;
  timeout?: number;
}

export interface WsMessageResult {
  sent: string;
  received: string;
  latencyMs: number;
  matched: boolean;
}

export interface WsVerifyResult {
  connected: boolean;
  messages: WsMessageResult[];
  success: boolean;
  error?: string;
}

// Task #8: Failure advice type
export interface FailureAdvice {
  possible_causes: string[];
  suggested_actions: string[];
  severity: 'critical' | 'warning' | 'info';
  category: string;
}

// Web verification action types
export type WebActionType =
  | 'navigate'
  | 'click'
  | 'fill'
  | 'screenshot'
  | 'check_text'
  | 'check_visible'
  | 'wait'
  | 'snapshot'        // Task #1: accessibility tree snapshot
  | 'mock_route'      // Task #3: network mocking
  | 'clear_mocks'     // Task #3: clear all mocks
  | 'console_log'     // Task #10: capture browser console messages
  | 'evaluate'        // Task #10: run arbitrary JS in page
  | 'visual_compare'  // Visual regression comparison
  | 'a11y_audit'      // Accessibility audit
  | 'performance'     // Performance metrics collection
  | 'wait_stable';    // Wait for network idle + DOM stable

export interface WebAction {
  type: WebActionType;
  url?: string;          // for navigate
  selector?: string;     // for click, fill, check_text, check_visible, wait
  value?: string;        // for fill
  expected?: string;     // for check_text
  name?: string;         // for screenshot
  timeout?: number;      // for wait (ms)
  // mock_route fields (Task #3)
  pattern?: string;      // URL pattern to intercept
  status?: number;       // mock response status
  body?: string;         // mock response body
  headers?: Record<string, string>; // mock response headers
  // evaluate fields (Task #10)
  script?: string;       // JS expression to evaluate
  // visual_compare fields
  threshold?: number;    // pixel diff threshold percentage (default: 0.1)
  // record_video support
  record_video?: boolean;
  video_path?: string;   // populated in result when recording enabled
}

export interface WebVerifyParams {
  url: string;
  actions: WebAction[];
  session_id?: string;       // Task #2: named browser session for persistence
  pause_on_failure?: boolean; // Task #10: stop on first failure, keep browser open
  headed?: boolean;          // Run in headed (non-headless) mode for debugging
  retries?: number;
  retry_delay?: number;
  record_video?: boolean;    // Record video; save only on failure
  network?: 'slow-3g' | 'fast-3g' | 'offline';
  device?: string;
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
  advice?: FailureAdvice;
  videoPath?: string;    // Path to recorded video (only set when record_video=true and failures exist)
}

// HTTP verification types
export interface HttpAssertions {
  status?: number;
  headers?: Record<string, string>;
  json?: Record<string, unknown>;
  body_contains?: string;
  schema?: Record<string, unknown>;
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
  advice?: FailureAdvice;
}

// Local verification types
export interface LocalVerifyParams {
  command: string;
  expected_exit_code?: number;
  expected_output?: string;
  timeout?: number;
  cwd?: string;
  retries?: number;
  retry_delay?: number;
}

export interface LocalVerifyResult {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  duration: number;
  success: boolean;
  message: string;
  advice?: FailureAdvice;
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
  // web session settings
  session_id?: string;
  pause_on_failure?: boolean;
  // orchestration (Feature #4)
  skip_if?: string;
  run_if?: string;
  group?: string;
  depends_on?: string[];
  on_failure?: 'skip_rest' | 'continue' | 'abort';
  // experience settings
  experience?: {
    check_accessibility?: boolean;
    check_performance?: boolean;
    check_errors?: boolean;
    user_journey_name?: string;
    expected_load_time?: number;
    viewport?: { width: number; height: number };
  };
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
  skipped: boolean;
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
  environment?: EnvironmentContext;
  regressionDiff?: ResultDiff;
}

// Task #5: Report metadata and failure analysis types
export interface ReportMetadata {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  totalDuration: number;
  passRate: number;
  averageDuration: number;
  slowestTarget: string;
  fastestTarget: string;
}

export interface FailureAnalysis {
  target: string;
  type: string;
  message: string;
  possible_cause: string;
  suggested_action: string;
}

// Task #6: Environment context type
export interface EnvironmentContext {
  os: {
    type: string;
    version: string;
    arch: string;
  };
  nodeVersion: string;
  npmVersion: string;
  git?: {
    branch: string;
    commit: string;
  };
  workingDirectory: string;
  timestamp: string;
  env: Record<string, string>;
}

// Task #9: Cache and diff types
export interface CacheEntry {
  suiteId: string;
  timestamp: string;
  results: unknown[];
}

export interface RegressionInfo {
  name: string;
  type: string;
  previousMessage: string;
  currentMessage: string;
}

export interface ResultDiff {
  newFailures: SuiteTargetResult[];
  fixedTests: SuiteTargetResult[];
  regressions: RegressionInfo[];
  unchanged: SuiteTargetResult[];
  previousTimestamp?: string;
}
