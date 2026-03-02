#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { verifyWeb } from './tools/verify-web.js';
import { debugWeb } from './tools/debug-web.js';
import { verifyLocal } from './tools/verify-local.js';
import { verifyHttp } from './tools/verify-http.js';
import { runSuite } from './tools/run-suite.js';
import { generateReport } from './tools/generate-report.js';
import { loadConfig } from './tools/load-config.js';
import { compareResultsTool } from './tools/compare-results.js';
import { planVerification } from './tools/plan-verification.js';

const server = new McpServer({
  name: 'function-check',
  version: '6.1.0',
});

function toolError(tool: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: true, message, tool }, null, 2) }],
    isError: true as const,
  };
}

// Shared action schema used by verify_web and debug_web
const webActionSchema = z.object({
  type: z.enum([
    'navigate', 'click', 'fill', 'screenshot', 'check_text', 'check_visible', 'wait',
    'snapshot', 'mock_route', 'clear_mocks', 'console_log', 'evaluate',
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
});

// Tool: verify_web
server.tool(
  'verify_web',
  'Verify web application behavior by running a sequence of browser actions',
  {
    url: z.string().describe('The starting URL to navigate to'),
    actions: z.array(webActionSchema).describe('Sequence of browser actions to execute'),
    session_id: z.string().optional().describe('Named session ID — reuse browser context across calls to preserve login state'),
    pause_on_failure: z.boolean().optional().describe('Stop on first failed action'),
  },
  async ({ url, actions, session_id, pause_on_failure }) => {
    try {
      const result = await verifyWeb({ url, actions, session_id, pause_on_failure });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('verify_web', error);
    }
  }
);

// Tool: debug_web
server.tool(
  'debug_web',
  'Debug web application in a headed browser (headless: false) — supports console capture, JS evaluation, and pause-on-failure',
  {
    url: z.string().describe('The starting URL to navigate to'),
    actions: z.array(webActionSchema).describe('Sequence of browser actions to execute'),
    session_id: z.string().optional().describe('Named session ID for persistent browser context'),
    pause_on_failure: z.boolean().optional().describe('Keep browser open on first failure for manual inspection'),
  },
  async ({ url, actions, session_id, pause_on_failure }) => {
    try {
      const result = await debugWeb({ url, actions, session_id, pause_on_failure });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('debug_web', error);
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

// Tool: generate_report
server.tool(
  'generate_report',
  'Generate a Markdown report from verification results and save it to disk',
  {
    title: z.string().describe('Title of the report'),
    results: z.array(z.any()).describe('Array of verification results (web or local)'),
    output_path: z.string().optional().describe('File path to save the report (default: reports/report-<timestamp>.md)'),
  },
  async ({ title, results, output_path }) => {
    try {
      const { filePath, content } = await generateReport({ title, results, output_path });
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

// Tool: verify_http
server.tool(
  'verify_http',
  'Verify HTTP API endpoints with declarative assertions — supports JSONPath, status codes, headers, and variable extraction',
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
  'Execute an entire YAML test suite in one call — runs all targets sequentially with variable chaining, auto-retry, and automatic report generation',
  {
    config_path: z.string().describe('Path to the YAML config file'),
    output_path: z.string().optional().describe('Custom report output path'),
  },
  async ({ config_path, output_path }) => {
    try {
      const result = await runSuite({ config_path, output_path });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return toolError('run_suite', error);
    }
  }
);

// Tool: load_config
server.tool(
  'load_config',
  'Load and parse a YAML configuration file for function-check',
  {
    config_path: z.string().describe('Path to the YAML config file'),
  },
  async ({ config_path }) => {
    try {
      const config = await loadConfig(config_path);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(config, null, 2) }],
      };
    } catch (error) {
      return toolError('load_config', error);
    }
  }
);

// Tool: compare_results
server.tool(
  'compare_results',
  'Compare current verification results against a previously cached run — identifies regressions, new failures, and fixed tests',
  {
    current_results: z.array(z.any()).describe('Array of SuiteTargetResult objects from the current run'),
    suite_id: z.string().optional().describe('Suite identifier used to locate cached results (default: "default")'),
  },
  async ({ current_results, suite_id }) => {
    try {
      const output = await compareResultsTool({
        current_results: current_results as Parameters<typeof compareResultsTool>[0]['current_results'],
        suite_id,
      });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(output, null, 2) }],
      };
    } catch (error) {
      return toolError('compare_results', error);
    }
  }
);

// Tool: plan_verification
server.tool(
  'plan_verification',
  'Generate a structured verification plan from a natural language description — produces concrete steps ready to pass to verify_web, verify_http, or verify_local',
  {
    description: z.string().describe('Natural language description of what to verify (e.g. "test login flow", "verify the /users API returns 200")'),
    target_url: z.string().optional().describe('URL of the web page or API endpoint to verify'),
    target_command: z.string().optional().describe('Shell command to verify (for local targets)'),
    target_type: z.enum(['web', 'http', 'local']).optional().describe('Force a specific target type — inferred from description when omitted'),
  },
  async ({ description, target_url, target_command, target_type }) => {
    try {
      const plan = planVerification({ description, target_url, target_command, target_type });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(plan, null, 2) }],
      };
    } catch (error) {
      return toolError('plan_verification', error);
    }
  }
);

// Start server
const transport = new StdioServerTransport();
await server.connect(transport);
