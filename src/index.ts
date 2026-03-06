#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { verifyWeb } from './tools/verify-web.js';
import { verifyLocal } from './tools/verify-local.js';
import { verifyHttp } from './tools/verify-http.js';
import { runSuite } from './tools/run-suite.js';
import { generateReport } from './tools/generate-report.js';
import { discover } from './tools/discover.js';
import { verifyWs } from './tools/verify-ws.js';
import { getAllVariables } from './utils/session-context.js';

// Module-level verification history store (last 10 results)
const verificationHistory: unknown[] = [];

const server = new McpServer({
  name: 'function-check',
  version: '8.0.0',
});

function toolError(tool: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: true, message, tool }, null, 2) }],
    isError: true as const,
  };
}

// Shared action schema used by verify_web
const webActionSchema = z.object({
  type: z.enum([
    'navigate', 'click', 'fill', 'screenshot', 'check_text', 'check_visible', 'wait',
    'snapshot', 'mock_route', 'clear_mocks', 'console_log', 'evaluate',
    'visual_compare', 'a11y_audit', 'performance', 'wait_stable',
  ]),
  url: z.string().optional().describe('URL for navigate action'),
  selector: z.string().optional().describe('CSS selector for click, fill, check_text, check_visible, wait'),
  value: z.string().optional().describe('Value for fill action'),
  expected: z.string().optional().describe('Expected text for check_text action'),
  name: z.string().optional().describe('Filename for screenshot action'),
  timeout: z.number().optional().describe('Timeout in ms for wait / console_log action'),
  pattern: z.string().optional().describe('URL pattern to intercept for mock_route'),
  status: z.number().optional().describe('Mock response status code for mock_route'),
  body: z.string().optional().describe('Mock response body for mock_route'),
  headers: z.record(z.string(), z.string()).optional().describe('Mock response headers for mock_route'),
  script: z.string().optional().describe('JavaScript expression to evaluate for evaluate action'),
  threshold: z.number().optional().describe('Pixel diff threshold percentage for visual_compare (default: 0.1)'),
});

// Tool: verify_web
server.tool(
  'verify_web',
  `Verify web application behavior by running a sequence of browser actions. STRICT by default:
- navigate action FAILS on HTTP 4xx/5xx error responses
- Uncaught JS exceptions are auto-detected and reported as failures
- Browser console errors are auto-captured
Always include check_text or check_visible assertions after interactions to verify the result — clicking a button without checking the outcome is NOT a valid test.`,
  {
    url: z.string().describe('The starting URL to navigate to'),
    actions: z.array(webActionSchema).describe('Sequence of browser actions to execute'),
    session_id: z.string().optional().describe('Named session ID — reuse browser context across calls to preserve login state'),
    pause_on_failure: z.boolean().optional().describe('Stop on first failed action'),
    headed: z.boolean().optional().describe('Run in headed (non-headless) browser mode for debugging — keeps browser visible'),
    record_video: z.boolean().optional().describe('Record video of the browser session — saved only when there are failures'),
  },
  async ({ url, actions, session_id, pause_on_failure, headed, record_video }) => {
    try {
      const result = await verifyWeb({ url, actions, session_id, pause_on_failure, headed, record_video });
      verificationHistory.push(result);
      if (verificationHistory.length > 10) verificationHistory.shift();
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('verify_web', error);
    }
  }
);

// Tool: verify_local
server.tool(
  'verify_local',
  'Verify local command execution — run a shell command and check its exit code and output',
  {
    command: z.string().describe('The shell command to execute'),
    expected_exit_code: z.number().optional().describe('Expected exit code (default: 0)'),
    expected_output: z.string().optional().describe('String that must appear in stdout'),
    timeout: z.number().optional().describe('Timeout in ms (default: 30000)'),
    cwd: z.string().optional().describe('Working directory for the command'),
  },
  async ({ command, expected_exit_code, expected_output, timeout, cwd }) => {
    try {
      const result = await verifyLocal({ command, expected_exit_code, expected_output, timeout, cwd });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('verify_local', error);
    }
  }
);

// Tool: verify_http
server.tool(
  'verify_http',
  `Verify HTTP API endpoints with declarative assertions. STRICT by default:
- Returns FAIL for HTTP 4xx/5xx even without explicit assertions
- Always include assert.status or assert.json to make verification meaningful
- Without assertions, only connectivity is verified (but errors are still caught)
Supports JSONPath, status codes, headers, body substring checks, and variable extraction.`,
  {
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().describe('HTTP method (default: GET)'),
    url: z.string().describe('The URL to send the request to'),
    headers: z.record(z.string(), z.string()).optional().describe('Request headers'),
    body: z.any().optional().describe('Request body (auto-serialized to JSON)'),
    timeout: z.number().optional().describe('Timeout in ms (default: 30000)'),
    assert: z.object({
      status: z.number().optional().describe('Expected HTTP status code'),
      headers: z.record(z.string(), z.string()).optional().describe('Expected response headers (case-insensitive)'),
      json: z.record(z.string(), z.any()).optional().describe('JSONPath assertions: {"$.data.id": "expected_value"}'),
      body_contains: z.string().optional().describe('Substring that must appear in response body'),
    }).optional().describe('Assertions to validate the response'),
    extract: z.record(z.string(), z.string()).optional().describe('Extract values from response: {"var_name": "$.json.path"}'),
    retries: z.number().optional().describe('Number of retry attempts on failure (default: 0)'),
    retry_delay: z.number().optional().describe('Base retry delay in ms, doubles each attempt (default: 1000)'),
  },
  async (params) => {
    try {
      const result = await verifyHttp({
        ...params,
        headers: params.headers as Record<string, string> | undefined,
        assert: params.assert ? {
          ...params.assert,
          headers: params.assert.headers as Record<string, string> | undefined,
          json: params.assert.json as Record<string, unknown> | undefined,
        } : undefined,
      });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('verify_http', error);
    }
  }
);

// Tool: run_suite
server.tool(
  'run_suite',
  'Execute an entire YAML test suite in one call — runs all targets sequentially with variable chaining, auto-retry, and automatic report generation. Pass compare: true to auto-compare against the previous cached run.',
  {
    config_path: z.string().describe('Path to the YAML config file'),
    output_path: z.string().optional().describe('Custom report output path'),
    compare: z.boolean().optional().describe('Compare results against previous cached run and include regression diff in output'),
  },
  async ({ config_path, output_path, compare }) => {
    try {
      const result = await runSuite({ config_path, output_path, compare });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('run_suite', error);
    }
  }
);

// Tool: generate_report
server.tool(
  'generate_report',
  `Generate a feature checklist report from verification results.
When checklist is provided, outputs a feature table format:
| # | Feature | Type | Status | Details |
This is the primary output format — use discover's checklist, update each item's status after verification, then pass it here.`,
  {
    title: z.string().describe('Title of the report'),
    results: z.array(z.any()).describe('Array of verification results (web or local)'),
    output_path: z.string().optional().describe('File path to save the report (default: reports/report-<timestamp>.md)'),
    checklist: z.array(z.object({
      id: z.number(),
      feature: z.string(),
      page: z.string(),
      type: z.string(),
      selector: z.string().optional(),
      status: z.enum(['pending', 'pass', 'fail', 'skip']),
      error: z.string().optional(),
      duration: z.number().optional(),
      details: z.record(z.string(), z.any()).optional(),
    })).optional().describe('Feature checklist from discover — with status updated after verification'),
  },
  async ({ title, results, output_path, checklist }) => {
    try {
      const { filePath, content } = await generateReport({
        title,
        results,
        output_path,
        checklist: checklist as import('./types.js').FeatureChecklistItem[] | undefined,
      });
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ filePath, content }, null, 2),
          },
        ],
      };
    } catch (error) {
      return toolError('generate_report', error);
    }
  }
);

// Tool: discover
server.tool(
  'discover',
  `Crawl a website and generate a comprehensive feature checklist for QA verification.
Discovers ALL pages (same-origin, depth-limited), and for each page extracts: forms, buttons, links, inputs, navigation, interactive components.
Returns a structured feature checklist (id, feature name, page, type, selector, status) that you MUST use to systematically verify every feature.
IMPORTANT: After calling discover, iterate through each checklist item and verify it using verify_web or verify_http. Report results as a feature table.`,
  {
    url: z.string().describe('The starting URL to crawl'),
    type: z.enum(['web', 'api']).optional().describe('Force discovery type — auto-detected when omitted'),
    depth: z.number().optional().describe('Max crawl depth (default: 3, max: 5). 0 = single page only'),
  },
  async ({ url, type, depth }) => {
    try {
      const result = await discover({ url, type, depth: Math.min(depth ?? 3, 5) });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('discover', error);
    }
  }
);

// Tool: verify_ws
server.tool(
  'verify_ws',
  'Verify WebSocket endpoints — connect, send messages, and assert expected responses with latency measurement',
  {
    url: z.string().describe('WebSocket URL (ws:// or wss://)'),
    messages: z.array(z.object({
      send: z.string().describe('Message to send'),
      expect: z.string().optional().describe('Expected substring in the response'),
      timeout: z.number().optional().describe('Per-message response timeout in ms (default: 5000)'),
    })).optional().describe('Sequence of messages to send and expected responses'),
    headers: z.record(z.string(), z.string()).optional().describe('WebSocket connection headers'),
    timeout: z.number().optional().describe('Connection timeout in ms (default: 10000)'),
  },
  async ({ url, messages, headers, timeout }) => {
    try {
      const result = await verifyWs({ url, messages, headers, timeout });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('verify_ws', error);
    }
  }
);

// MCP Resource: session://variables
server.resource(
  'session-variables',
  'session://variables',
  { description: 'Current session variables stored across verify_web / verify_http calls' },
  () => {
    const vars = Object.fromEntries(getAllVariables());
    return {
      contents: [{
        uri: 'session://variables',
        mimeType: 'application/json',
        text: JSON.stringify(vars, null, 2),
      }],
    };
  }
);

// MCP Resource: session://history
server.resource(
  'session-history',
  'session://history',
  { description: 'Last 10 verification results from this session' },
  () => {
    return {
      contents: [{
        uri: 'session://history',
        mimeType: 'application/json',
        text: JSON.stringify(verificationHistory, null, 2),
      }],
    };
  }
);

// MCP Resource: config://schema
server.resource(
  'config-schema',
  'config://schema',
  { description: 'YAML config schema documentation for function-check test suites' },
  () => {
    const schema = `# function-check YAML Config Schema

## Top-level fields
- name: string               # Suite name (required)
- targets: Target[]          # List of targets to verify (required)

## Target fields (all targets)
- type: 'web' | 'http' | 'local'  # Target type (required)
- name: string                     # Target name (required)
- timeout: number                  # Timeout in ms (optional)
- retries: number                  # Retry count on failure (optional)
- retry_delay: number              # Base retry delay ms (optional)
- skip_if: string                  # Skip if variable expression is truthy (optional)
- run_if: string                   # Run only if variable expression is truthy (optional)
- group: string                    # Group name for filtering (optional)
- depends_on: string[]             # Wait for these target names to complete first (optional)
- on_failure: 'skip_rest' | 'continue' | 'abort'  # Failure behavior (optional)

## Web target fields (type: web)
- url: string                      # Starting URL (required)
- actions: WebAction[]             # Browser action sequence (required)
- session_id: string               # Named browser session for persistence (optional)
- pause_on_failure: boolean        # Stop on first failure (optional)
- headed: boolean                  # Show browser window (optional)
- record_video: boolean            # Record video on failure (optional)
- network: 'slow-3g' | 'fast-3g' | 'offline'  # Network throttling (optional)
- device: string                   # Playwright device name for emulation (optional)

## WebAction types
- navigate: { url }                # Navigate to URL
- click: { selector }              # Click element
- fill: { selector, value }        # Fill input with value
- screenshot: { name }             # Save screenshot
- check_text: { selector, expected }  # Assert element text contains expected
- check_visible: { selector }      # Assert element is visible
- wait: { selector, timeout }      # Wait for element to appear
- snapshot:                        # Capture accessibility tree
- mock_route: { pattern, status, body, headers }  # Mock network requests
- clear_mocks:                     # Clear all network mocks
- console_log: { timeout }         # Capture browser console output
- evaluate: { script }             # Run arbitrary JS in page context
- visual_compare: { name, threshold }  # Visual regression comparison
- a11y_audit:                      # WCAG accessibility audit
- performance:                     # Collect Core Web Vitals and timing
- wait_stable: { timeout }         # Wait for network idle + DOM stable

## HTTP target fields (type: http)
- url: string                      # Request URL (required)
- method: GET | POST | PUT | PATCH | DELETE  # HTTP method (default: GET)
- headers: Record<string, string>  # Request headers (optional)
- body: any                        # Request body, auto-JSON-serialized (optional)
- assert: { status, headers, json, body_contains }  # Assertions (optional)
- extract: Record<string, string>  # Extract values: { varName: "$.json.path" } (optional)

## Local target fields (type: local)
- command: string                  # Shell command to run (required)
- expected_exit_code: number       # Expected exit code (default: 0)
- expected_output: string          # Expected substring in stdout (optional)
- cwd: string                      # Working directory (optional)

## Variable substitution
Use \${variable_name} syntax in any string field to reference extracted variables.
`;
    return {
      contents: [{
        uri: 'config://schema',
        mimeType: 'text/markdown',
        text: schema,
      }],
    };
  }
);

// Start server
const transport = new StdioServerTransport();
await server.connect(transport);
