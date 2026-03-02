import type { FailureAdvice } from '../types.js';

interface FailureResult {
  success?: boolean;
  message?: string;
  exitCode?: number | null;
  status?: number | null;
  results?: Array<{ success: boolean; message: string }>;
}

function detectCategory(result: FailureResult): FailureAdvice | null {
  const message = result.message ?? '';
  const messageLower = message.toLowerCase();

  // Web: selector not found
  if (
    messageLower.includes('selector') ||
    messageLower.includes('locator') ||
    messageLower.includes('element') && messageLower.includes('not found')
  ) {
    return {
      possible_causes: [
        'Element does not exist on the page',
        'Page has not fully loaded yet',
        'Selector is incorrect or targets a different element',
        'Element is inside a shadow DOM or iframe',
      ],
      suggested_actions: [
        'Verify the page URL is correct and the page loaded successfully',
        'Use a snapshot action to inspect the accessibility tree',
        'Try a more specific or alternative CSS selector',
        'Add a wait action before the failing action to allow page load',
      ],
      severity: 'warning',
      category: 'selector_not_found',
    };
  }

  // Timeout
  if (messageLower.includes('timeout') || messageLower.includes('timed out')) {
    return {
      possible_causes: [
        'Network is slow or the server is under heavy load',
        'The element never appears (wrong selector or feature flag)',
        'Wait condition is too strict',
      ],
      suggested_actions: [
        'Increase the timeout value for the failing action',
        'Check network connectivity and server responsiveness',
        'Verify the element or response actually exists under normal conditions',
        'Add a wait action to confirm preconditions before the failing step',
      ],
      severity: 'warning',
      category: 'timeout',
    };
  }

  // HTTP 401 / 403
  if (
    result.status === 401 ||
    result.status === 403 ||
    messageLower.includes('401') ||
    messageLower.includes('403') ||
    messageLower.includes('unauthorized') ||
    messageLower.includes('forbidden')
  ) {
    const is401 = result.status === 401 || messageLower.includes('401') || messageLower.includes('unauthorized');
    return {
      possible_causes: is401
        ? [
            'Missing or expired authentication token',
            'Incorrect credentials provided',
            'Session cookie has expired',
          ]
        : [
            'Authenticated user lacks permission for this resource',
            'IP address or origin is blocked',
            'CORS policy is rejecting the request',
          ],
      suggested_actions: [
        'Check that Authorization headers are set correctly',
        'Refresh or regenerate the access token',
        'Verify the account has the required permissions',
        'Review API documentation for required auth scheme',
      ],
      severity: 'critical',
      category: is401 ? 'http_401' : 'http_403',
    };
  }

  // HTTP 404
  if (result.status === 404 || messageLower.includes('404') || messageLower.includes('not found')) {
    return {
      possible_causes: [
        'URL path is incorrect',
        'Resource has been moved or deleted',
        'Required path parameter is missing or wrong',
      ],
      suggested_actions: [
        'Verify the endpoint path against the API documentation',
        'Check for typos in the URL',
        'Ensure any required route parameters are populated',
      ],
      severity: 'warning',
      category: 'http_404',
    };
  }

  // HTTP 500
  if (
    (result.status !== undefined && result.status !== null && result.status >= 500) ||
    messageLower.includes('500') ||
    messageLower.includes('server error') ||
    messageLower.includes('internal server')
  ) {
    return {
      possible_causes: [
        'Server-side exception or unhandled error',
        'Invalid or malformed request payload',
        'Upstream dependency (database, external API) is unavailable',
      ],
      suggested_actions: [
        'Check the request payload for required fields and correct types',
        'Review server logs for the stack trace',
        'Verify upstream services are healthy',
        'Test with a minimal request body to isolate the issue',
      ],
      severity: 'critical',
      category: 'http_500',
    };
  }

  // Connection refused
  if (
    messageLower.includes('connection refused') ||
    messageLower.includes('econnrefused') ||
    messageLower.includes('connect econnrefused')
  ) {
    return {
      possible_causes: [
        'Server is not running',
        'Incorrect host or port in the URL',
        'Firewall is blocking the connection',
      ],
      suggested_actions: [
        'Start the server and confirm it is listening',
        'Verify the host and port in the target URL',
        'Check firewall rules or proxy settings',
      ],
      severity: 'critical',
      category: 'connection_refused',
    };
  }

  // Local: ENOENT (command not found)
  if (
    messageLower.includes('enoent') ||
    messageLower.includes('command not found') ||
    messageLower.includes('not found:')
  ) {
    return {
      possible_causes: [
        'Command or executable is not installed',
        'Executable is not in the system PATH',
        'Typo in the command name',
      ],
      suggested_actions: [
        'Install the required tool or package',
        'Verify the command name is correct',
        'Check PATH environment variable includes the tool directory',
        'Use an absolute path to the executable',
      ],
      severity: 'critical',
      category: 'command_not_found',
    };
  }

  // Local: non-zero exit code
  if (
    (result.exitCode !== undefined && result.exitCode !== null && result.exitCode !== 0) ||
    (messageLower.includes('exit code') && !messageLower.includes('exit code 0'))
  ) {
    return {
      possible_causes: [
        'Command failed during execution',
        'Required dependency or file is missing',
        'Incorrect arguments or flags passed to the command',
      ],
      suggested_actions: [
        'Check stderr output for the error message',
        'Verify all required dependencies are installed',
        'Test the command manually in a terminal',
        'Review the expected exit code and adjust if needed',
      ],
      severity: 'warning',
      category: 'nonzero_exit_code',
    };
  }

  return null;
}

function detectWebActionFailure(result: FailureResult): FailureAdvice | null {
  const failedMessages = (result.results ?? [])
    .filter((r) => !r.success)
    .map((r) => r.message.toLowerCase());

  if (failedMessages.length === 0) return null;

  const combined = failedMessages.join(' ');

  if (combined.includes('timeout') || combined.includes('timed out')) {
    return {
      possible_causes: [
        'Element never appeared within the timeout window',
        'Page navigation was slow',
        'Selector targets an element that does not exist',
      ],
      suggested_actions: [
        'Increase the timeout value on the failing action',
        'Add a wait action to confirm the page is ready',
        'Use a snapshot action to inspect the current page state',
      ],
      severity: 'warning',
      category: 'timeout',
    };
  }

  if (
    combined.includes('selector') ||
    combined.includes('locator') ||
    combined.includes('not found') ||
    combined.includes('not visible')
  ) {
    return {
      possible_causes: [
        'CSS selector does not match any element',
        'Element is hidden or not rendered at this point in the flow',
        'Page has not finished loading',
      ],
      suggested_actions: [
        'Use a snapshot action before the failing step to inspect available elements',
        'Try a more general or attribute-based selector',
        'Add a wait action to ensure the page has loaded',
      ],
      severity: 'warning',
      category: 'selector_not_found',
    };
  }

  return {
    possible_causes: ['One or more browser actions failed — see individual results for details'],
    suggested_actions: [
      'Review the results array for specific failure messages',
      'Take a screenshot at the point of failure to inspect the page state',
      'Run the actions interactively to observe the browser behavior',
    ],
    severity: 'info',
    category: 'web_action_failure',
  };
}

export function analyzeFailure(result: unknown): FailureAdvice | undefined {
  if (typeof result !== 'object' || result === null) return undefined;

  const r = result as FailureResult;

  // Only advise on failures
  if (r.success === true) return undefined;

  // Web results have a nested results array
  if (Array.isArray(r.results) && r.results && r.results.length > 0) {
    const webAdvice = detectWebActionFailure(r);
    return webAdvice ?? undefined;
  }

  // HTTP and local results
  const advice = detectCategory(r);
  return advice ?? undefined;
}
