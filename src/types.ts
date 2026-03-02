// Task #8: Failure advice type
export interface FailureAdvice {
  possible_causes: string[];
  suggested_actions: string[];
  severity: 'critical' | 'warning' | 'info';
  category: string;
}

// Task #7: Plan verification types
export interface PlanVerificationParams {
  description: string;
  target_url?: string;
  target_command?: string;
  target_type?: 'web' | 'http' | 'local';
}

export interface PlannedStep {
  type: 'web' | 'http' | 'local';
  description: string;
  action: WebAction | HttpVerifyParams | LocalVerifyParams;
}

export interface VerificationPlan {
  description: string;
  target_type: 'web' | 'http' | 'local';
  steps: PlannedStep[];
  estimated_duration: number;
  confidence_level: 'high' | 'medium' | 'low';
  notes: string[];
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
  | 'evaluate';       // Task #10: run arbitrary JS in page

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
}

export interface WebVerifyParams {
  url: string;
  actions: WebAction[];
  session_id?: string;       // Task #2: named browser session for persistence
  pause_on_failure?: boolean; // Task #10: stop on first failure, keep browser open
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
  advice?: FailureAdvice;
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

// ============================================================
// Experience types — user experience simulation & analysis
// ============================================================

export type ExperienceGrade = 'excellent' | 'good' | 'acceptable' | 'poor' | 'critical';

export interface GradedMetric {
  name: string;
  value: number;
  unit: string;
  grade: ExperienceGrade;
  explanation: string;
}

// Performance metrics
export interface PerformanceMetrics {
  ttfb: number;
  fcp: number;
  lcp: number;
  cls: number;
  domContentLoaded: number;
  fullLoad: number;
  perceivedSpeed: ExperienceGrade;
  responsiveness: ExperienceGrade;
  graded: GradedMetric[];
}

export interface HttpPerformanceMetrics {
  responseTime: number;
  ttfb: number;
  payloadSize: number;
  compressionUsed: boolean;
  grade: ExperienceGrade;
  graded: GradedMetric[];
}

export interface CliPerformanceMetrics {
  startupTime: number;
  totalTime: number;
  outputVolume: number;
  progressFeedback: boolean;
  grade: ExperienceGrade;
  graded: GradedMetric[];
}

// UX flow analysis
export interface FrictionPoint {
  step: number;
  action: string;
  issue: string;
  severity: 'high' | 'medium' | 'low';
  suggestion: string;
}

export interface UxFlowAnalysis {
  totalSteps: number;
  totalDuration: number;
  averageStepDuration: number;
  slowestStep: { step: number; action: string; duration: number };
  frictionPoints: FrictionPoint[];
  navigationClarity: ExperienceGrade;
  feedbackQuality: ExperienceGrade;
  overallFlow: ExperienceGrade;
}

// Error experience analysis
export interface ErrorExperienceEntry {
  source: string;
  rawMessage: string;
  isUserFriendly: boolean;
  hasRecoveryGuidance: boolean;
  containsJargon: boolean;
  jargonTerms: string[];
  grade: ExperienceGrade;
  suggestion: string;
}

export interface ErrorExperienceAnalysis {
  errorsEncountered: number;
  entries: ErrorExperienceEntry[];
  overallErrorExperience: ExperienceGrade;
}

// Accessibility evaluation
export interface AccessibilityIssue {
  rule: string;
  severity: 'critical' | 'serious' | 'moderate' | 'minor';
  element: string;
  description: string;
  impact: string;
}

export interface AccessibilityEvaluation {
  issues: AccessibilityIssue[];
  keyboardNavigable: boolean;
  hasAriaLandmarks: boolean;
  imagesHaveAlt: boolean;
  formLabelsPresent: boolean;
  colorContrastIssues: number;
  overallAccessibility: ExperienceGrade;
}

// Experience results
export interface WebExperienceResult {
  url: string;
  performance: PerformanceMetrics;
  uxFlow: UxFlowAnalysis;
  errorExperience: ErrorExperienceAnalysis;
  accessibility: AccessibilityEvaluation;
  overallExperience: ExperienceGrade;
  narrative: string;
  screenshots: string[];
}

export interface HttpExperienceResult {
  method: string;
  url: string;
  performance: HttpPerformanceMetrics;
  errorExperience: ErrorExperienceAnalysis;
  developerExperience: {
    hasDocumentationLink: boolean;
    responseFormatConsistent: boolean;
    errorFormatStandardized: boolean;
    hasRateLimitHeaders: boolean;
    hasPagination: boolean;
  };
  overallExperience: ExperienceGrade;
  narrative: string;
}

export interface CliExperienceResult {
  command: string;
  performance: CliPerformanceMetrics;
  errorExperience: ErrorExperienceAnalysis;
  outputExperience: {
    isStructured: boolean;
    hasColor: boolean;
    hasProgressIndicator: boolean;
    outputClarity: ExperienceGrade;
  };
  overallExperience: ExperienceGrade;
  narrative: string;
}

// Experience suite results
export interface ExperienceSuiteTargetResult {
  name: string;
  type: string;
  overallExperience: ExperienceGrade;
  duration: number;
  narrative: string;
  details: WebExperienceResult | HttpExperienceResult | CliExperienceResult;
}

export interface ExperienceSuiteResult {
  name: string;
  totalTargets: number;
  duration: number;
  results: ExperienceSuiteTargetResult[];
  reportPath: string;
  overallExperience: ExperienceGrade;
}
