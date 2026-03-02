import type {
  PlanVerificationParams,
  VerificationPlan,
  PlannedStep,
  WebAction,
  HttpVerifyParams,
  LocalVerifyParams,
} from '../types.js';

// Keyword sets for heuristic matching
const KEYWORDS = {
  login: ['login', 'sign in', 'signin', 'authenticate', 'auth', 'log in'],
  form: ['form', 'submit', 'fill', 'input', 'registration', 'register', 'signup', 'sign up'],
  navigation: ['navigate', 'visit', 'open', 'go to', 'browse', 'page', 'link', 'menu'],
  visibility: ['visible', 'appear', 'shown', 'display', 'present', 'exist'],
  text: ['text', 'content', 'title', 'heading', 'message', 'label', 'paragraph'],
  click: ['click', 'button', 'press', 'tap', 'toggle', 'select', 'choose'],
  screenshot: ['screenshot', 'capture', 'snapshot', 'photo', 'image', 'visual'],
  search: ['search', 'query', 'find', 'filter', 'lookup'],
  modal: ['modal', 'dialog', 'popup', 'overlay', 'drawer'],
  logout: ['logout', 'log out', 'sign out', 'signout'],
  // HTTP keywords
  get: ['get', 'fetch', 'retrieve', 'list', 'read', 'load'],
  post: ['post', 'create', 'add', 'submit', 'send', 'upload'],
  put: ['put', 'update', 'edit', 'modify', 'patch', 'change'],
  delete: ['delete', 'remove', 'destroy'],
  auth_header: ['token', 'bearer', 'api key', 'authorization', 'apikey', 'api_key'],
  json: ['json', 'body', 'payload', 'response', 'data'],
  status: ['status', 'status code', '200', '201', '404', '500'],
  // Local keywords
  install: ['install', 'setup', 'dependency', 'dependencies', 'package'],
  build: ['build', 'compile', 'transpile', 'bundle'],
  test: ['test', 'spec', 'jest', 'vitest', 'mocha'],
  lint: ['lint', 'eslint', 'format', 'prettier'],
  start: ['start', 'run', 'serve', 'launch', 'boot'],
  version: ['version', '--version', '-v'],
  ping: ['ping', 'health', 'alive', 'up', 'running'],
};

function hasKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

function inferTargetType(params: PlanVerificationParams): 'web' | 'http' | 'local' {
  if (params.target_type) return params.target_type;

  const desc = params.description.toLowerCase();

  if (params.target_url) {
    // If URL looks like an API endpoint (no TLD-style path, or has /api/), prefer http
    if (params.target_url.includes('/api/') || desc.includes('api') || desc.includes('endpoint')) {
      return 'http';
    }
    return 'web';
  }

  if (params.target_command) return 'local';

  // Infer from description
  if (hasKeyword(desc, ['api', 'endpoint', 'request', 'curl', 'http', 'rest', 'graphql', 'webhook'])) return 'http';
  if (hasKeyword(desc, ['command', 'shell', 'terminal', 'script', 'cli', 'npm', 'node', 'python', 'bash'])) return 'local';
  return 'web'; // default
}

// --- Web plan builders ---

function buildLoginSteps(url: string): PlannedStep[] {
  const steps: PlannedStep[] = [
    {
      type: 'web',
      description: 'Navigate to login page',
      action: { type: 'navigate', url } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Wait for login form to be visible',
      action: { type: 'wait', selector: 'form, [data-testid="login-form"], #login-form', timeout: 5000 } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Fill username/email field',
      action: { type: 'fill', selector: 'input[type="email"], input[name="username"], input[name="email"], #username, #email', value: 'user@example.com' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Fill password field',
      action: { type: 'fill', selector: 'input[type="password"], input[name="password"], #password', value: 'password123' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Click submit button',
      action: { type: 'click', selector: 'button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Sign in")' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Verify successful login (dashboard or redirect)',
      action: { type: 'check_visible', selector: '[data-testid="dashboard"], .dashboard, #dashboard, nav.authenticated' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Take screenshot of post-login state',
      action: { type: 'screenshot', name: 'post-login' } satisfies WebAction,
    },
  ];
  return steps;
}

function buildFormSteps(url: string, desc: string): PlannedStep[] {
  const isRegistration = hasKeyword(desc, ['register', 'registration', 'signup', 'sign up']);
  const steps: PlannedStep[] = [
    {
      type: 'web',
      description: `Navigate to ${isRegistration ? 'registration' : 'form'} page`,
      action: { type: 'navigate', url } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Wait for form to appear',
      action: { type: 'wait', selector: 'form', timeout: 5000 } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Take accessibility snapshot to identify form fields',
      action: { type: 'snapshot' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Fill first text input field',
      action: { type: 'fill', selector: 'input[type="text"]:first-of-type, input:not([type="submit"]):first-of-type', value: 'Test Value' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Click the submit button',
      action: { type: 'click', selector: 'button[type="submit"], input[type="submit"]' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Verify success message or redirect',
      action: { type: 'check_visible', selector: '.success, [data-testid="success"], .alert-success' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Take screenshot of result',
      action: { type: 'screenshot', name: 'form-result' } satisfies WebAction,
    },
  ];
  return steps;
}

function buildSearchSteps(url: string): PlannedStep[] {
  return [
    {
      type: 'web',
      description: 'Navigate to page',
      action: { type: 'navigate', url } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Wait for search input',
      action: { type: 'wait', selector: 'input[type="search"], input[name="q"], input[name="query"], #search', timeout: 5000 } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Fill search field',
      action: { type: 'fill', selector: 'input[type="search"], input[name="q"], input[name="query"], #search', value: 'test query' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Submit search (press Enter or click search button)',
      action: { type: 'click', selector: 'button[type="submit"], button[aria-label="Search"], .search-button' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Verify search results appear',
      action: { type: 'check_visible', selector: '.results, [data-testid="results"], .search-results, ul.results' } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Take screenshot of search results',
      action: { type: 'screenshot', name: 'search-results' } satisfies WebAction,
    },
  ];
}

function buildNavigationSteps(url: string, desc: string): PlannedStep[] {
  const steps: PlannedStep[] = [
    {
      type: 'web',
      description: 'Navigate to starting URL',
      action: { type: 'navigate', url } satisfies WebAction,
    },
    {
      type: 'web',
      description: 'Verify page title or main heading is visible',
      action: { type: 'check_visible', selector: 'h1, [data-testid="page-title"], .page-title' } satisfies WebAction,
    },
  ];

  if (hasKeyword(desc, KEYWORDS.text)) {
    steps.push({
      type: 'web',
      description: 'Check main content text',
      action: { type: 'check_text', selector: 'main, [role="main"], #content', expected: '' } satisfies WebAction,
    });
  }

  if (hasKeyword(desc, KEYWORDS.visibility)) {
    steps.push({
      type: 'web',
      description: 'Verify key UI elements are visible',
      action: { type: 'check_visible', selector: 'nav, header, main' } satisfies WebAction,
    });
  }

  steps.push({
    type: 'web',
    description: 'Take screenshot of page state',
    action: { type: 'screenshot', name: 'page-state' } satisfies WebAction,
  });

  return steps;
}

function buildWebPlan(params: PlanVerificationParams): Omit<VerificationPlan, 'description' | 'target_type'> {
  const url = params.target_url ?? 'https://example.com';
  const desc = params.description;

  let steps: PlannedStep[];
  const notes: string[] = ['Replace placeholder selectors with actual selectors from your application'];

  if (hasKeyword(desc, KEYWORDS.login)) {
    steps = buildLoginSteps(url);
    notes.push('Update credentials in fill actions with valid test account values');
    notes.push('Adjust selectors to match actual login form element names or IDs');
  } else if (hasKeyword(desc, KEYWORDS.search)) {
    steps = buildSearchSteps(url);
    notes.push('Adjust the search input selector to match your application');
  } else if (hasKeyword(desc, KEYWORDS.form)) {
    steps = buildFormSteps(url, desc);
    notes.push('Use the snapshot step output to identify the correct form field selectors');
  } else {
    steps = buildNavigationSteps(url, desc);
  }

  if (hasKeyword(desc, KEYWORDS.modal)) {
    steps.push({
      type: 'web',
      description: 'Verify modal/dialog is visible',
      action: { type: 'check_visible', selector: '[role="dialog"], .modal, .dialog' } satisfies WebAction,
    });
  }

  if (hasKeyword(desc, KEYWORDS.logout)) {
    steps.push({
      type: 'web',
      description: 'Click logout button',
      action: { type: 'click', selector: 'button:has-text("Logout"), a:has-text("Sign out"), [data-testid="logout"]' } satisfies WebAction,
    });
    steps.push({
      type: 'web',
      description: 'Verify redirect to login page after logout',
      action: { type: 'check_visible', selector: 'form[action*="login"], input[type="password"]' } satisfies WebAction,
    });
  }

  const estimatedDuration = steps.length * 1500; // ~1.5 seconds per action
  const confidence = params.target_url ? 'medium' : 'low';

  return { steps, estimated_duration: estimatedDuration, confidence_level: confidence, notes };
}

// --- HTTP plan builders ---

function buildHttpPlan(params: PlanVerificationParams): Omit<VerificationPlan, 'description' | 'target_type'> {
  const url = params.target_url ?? 'https://api.example.com/endpoint';
  const desc = params.description;
  const steps: PlannedStep[] = [];
  const notes: string[] = ['Replace placeholder URL and values with your actual API details'];

  let method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET';
  if (hasKeyword(desc, KEYWORDS.delete)) {
    method = 'DELETE';
  } else if (hasKeyword(desc, KEYWORDS.put)) {
    method = 'PUT';
  } else if (hasKeyword(desc, KEYWORDS.post)) {
    method = 'POST';
  }

  const headers: Record<string, string> = {};
  if (hasKeyword(desc, KEYWORDS.auth_header)) {
    headers['Authorization'] = 'Bearer YOUR_TOKEN_HERE';
    notes.push('Replace YOUR_TOKEN_HERE with a valid auth token');
  }

  const baseRequest: Partial<HttpVerifyParams> = {
    method,
    url,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    assert: { status: method === 'POST' ? 201 : 200 },
  };

  // Health/ping check
  if (hasKeyword(desc, KEYWORDS.ping)) {
    steps.push({
      type: 'http',
      description: 'Health check — verify server is running',
      action: {
        method: 'GET',
        url,
        assert: { status: 200 },
      } satisfies HttpVerifyParams,
    });
  }

  // Main request
  if (method === 'POST' || method === 'PUT') {
    steps.push({
      type: 'http',
      description: `${method} request with JSON body`,
      action: {
        ...baseRequest,
        body: { key: 'value' },
        assert: { status: method === 'POST' ? 201 : 200 },
      } as HttpVerifyParams,
    });
    notes.push('Replace the body payload with the actual request fields your API expects');
  } else if (method === 'DELETE') {
    steps.push({
      type: 'http',
      description: 'DELETE request — remove resource',
      action: {
        ...baseRequest,
        assert: { status: 200 },
      } as HttpVerifyParams,
    });
  } else {
    steps.push({
      type: 'http',
      description: 'GET request — retrieve resource',
      action: {
        ...baseRequest,
        assert: { status: 200 },
        extract: { result: '$.data' },
      } as HttpVerifyParams,
    });
    notes.push('Adjust the JSONPath in "extract" to match the response structure of your API');
  }

  if (hasKeyword(desc, KEYWORDS.status)) {
    steps.push({
      type: 'http',
      description: 'Verify response contains expected fields',
      action: {
        method: 'GET',
        url,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
        assert: { status: 200, body_contains: '"success"' },
      } satisfies HttpVerifyParams,
    });
  }

  return {
    steps,
    estimated_duration: steps.length * 2000,
    confidence_level: params.target_url ? 'high' : 'medium',
    notes,
  };
}

// --- Local plan builders ---

function buildLocalPlan(params: PlanVerificationParams): Omit<VerificationPlan, 'description' | 'target_type'> {
  const desc = params.description;
  const baseCommand = params.target_command ?? 'node --version';
  const steps: PlannedStep[] = [];
  const notes: string[] = [];

  if (hasKeyword(desc, KEYWORDS.version)) {
    steps.push({
      type: 'local',
      description: 'Check tool version',
      action: {
        command: `${baseCommand.split(' ')[0]} --version`,
        expected_exit_code: 0,
        timeout: 5000,
      } satisfies LocalVerifyParams,
    });
  }

  if (hasKeyword(desc, KEYWORDS.install)) {
    steps.push({
      type: 'local',
      description: 'Install dependencies',
      action: {
        command: 'npm install',
        expected_exit_code: 0,
        timeout: 60000,
      } satisfies LocalVerifyParams,
    });
    notes.push('Adjust the install command if using yarn, pnpm, or bun');
  }

  if (hasKeyword(desc, KEYWORDS.lint)) {
    steps.push({
      type: 'local',
      description: 'Run linter',
      action: {
        command: 'npm run lint',
        expected_exit_code: 0,
        timeout: 30000,
      } satisfies LocalVerifyParams,
    });
  }

  if (hasKeyword(desc, KEYWORDS.build)) {
    steps.push({
      type: 'local',
      description: 'Build the project',
      action: {
        command: 'npm run build',
        expected_exit_code: 0,
        timeout: 120000,
      } satisfies LocalVerifyParams,
    });
    notes.push('Adjust build command to match your project setup');
  }

  if (hasKeyword(desc, KEYWORDS.test)) {
    steps.push({
      type: 'local',
      description: 'Run test suite',
      action: {
        command: 'npm test',
        expected_exit_code: 0,
        timeout: 120000,
      } satisfies LocalVerifyParams,
    });
  }

  if (hasKeyword(desc, KEYWORDS.start)) {
    steps.push({
      type: 'local',
      description: 'Start the application',
      action: {
        command: baseCommand,
        expected_exit_code: 0,
        timeout: 10000,
      } satisfies LocalVerifyParams,
    });
    notes.push('Start commands typically run indefinitely — consider using a health check endpoint instead');
  }

  // Default: run the provided command
  if (steps.length === 0) {
    steps.push({
      type: 'local',
      description: 'Run command and verify exit code',
      action: {
        command: baseCommand,
        expected_exit_code: 0,
        timeout: 30000,
      } satisfies LocalVerifyParams,
    });
    steps.push({
      type: 'local',
      description: 'Run command and verify output contains expected string',
      action: {
        command: baseCommand,
        expected_exit_code: 0,
        expected_output: 'expected text here',
        timeout: 30000,
      } satisfies LocalVerifyParams,
    });
    notes.push('Replace "expected text here" with the actual string you expect in the output');
  }

  return {
    steps,
    estimated_duration: steps.reduce((sum, s) => {
      const action = s.action as LocalVerifyParams;
      return sum + (action.timeout ?? 30000) * 0.1; // estimate 10% of timeout
    }, 0),
    confidence_level: params.target_command ? 'high' : 'medium',
    notes,
  };
}

// --- Main export ---

export function planVerification(params: PlanVerificationParams): VerificationPlan {
  const targetType = inferTargetType(params);

  let partial: Omit<VerificationPlan, 'description' | 'target_type'>;

  switch (targetType) {
    case 'web':
      partial = buildWebPlan(params);
      break;
    case 'http':
      partial = buildHttpPlan(params);
      break;
    case 'local':
      partial = buildLocalPlan(params);
      break;
  }

  return {
    description: params.description,
    target_type: targetType,
    ...partial,
  };
}
