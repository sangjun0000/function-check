# CLAUDE.md

## Project Overview

function-check v6.1.0 — AI-native verification platform. MCP server providing 7 tools for web, HTTP, CLI, and WebSocket testing with orchestration, smart reporting, and failure intelligence. Runs as a stdio MCP server consumed by AI agents (Claude, etc.).

## Tech Stack

- TypeScript (strict mode), Node.js ESM (`"type": "module"`)
- Playwright — browser automation for `verify_web`
- Vitest — test runner (all tests colocated with source as `*.test.ts`)
- `@modelcontextprotocol/sdk` — MCP server/transport primitives
- `jsonpath-plus` — JSONPath assertions in `verify_http`
- `yaml` — YAML config parsing for `run_suite`
- ESLint + `typescript-eslint` — linting
- No AJV in runtime dependencies (JSON Schema validation is implicit via type guards)

## Project Structure

```
src/
├── index.ts                        # MCP server entry: tool registrations, resource definitions
├── types.ts                        # All TypeScript types and interfaces (single source of truth)
│
├── tools/
│   ├── verify-web.ts               # Playwright browser automation (16 action types)
│   ├── verify-http.ts              # HTTP request with JSONPath/regex assertions + variable extraction
│   ├── verify-local.ts             # Shell command execution with exit code/output validation
│   ├── verify-ws.ts                # WebSocket connect/send/assert with latency measurement
│   ├── run-suite.ts                # YAML orchestration: DAG sort, parallel groups, conditions, regression
│   ├── generate-report.ts          # Markdown report generation with analytics
│   └── discover.ts                 # Page/API introspection (forms, buttons, links, endpoints)
│
└── utils/
    ├── config.ts                   # All hardcoded defaults (ServerConfig: dirs, timeouts, limits)
    ├── failure-advisor.ts          # Failure categorization → FailureAdvice (causes + actions)
    ├── session-context.ts          # Cross-call session variable store (Map<string, string>)
    ├── browser-session.ts          # Named Playwright browser context pool (reuse login state)
    ├── variables.ts                # ${variable_name} substitution in config target strings
    ├── condition-evaluator.ts      # skip_if / run_if expression evaluation
    ├── result-cache.ts             # Regression cache: save/load/compare suite results
    ├── retry.ts                    # withRetry() utility with exponential backoff
    ├── playwright.ts               # Playwright launch/page helpers
    ├── visual-regression.ts        # Screenshot diffing for visual_compare action
    ├── accessibility-checker.ts    # WCAG audit for a11y_audit action
    ├── performance-collector.ts    # Core Web Vitals + navigation timing for performance action
    ├── http-client.ts              # fetch wrapper with retry and timeout
    ├── reporter.ts                 # Report content builder (Markdown formatting, analytics)
    └── env-context.ts              # OS/Node/git environment snapshot for suite reports
```

## Tools (7)

### 1. `verify_web`
Run a sequence of browser actions via Playwright. Supports 16 action types:
- Navigation: `navigate`, `wait`, `wait_stable`
- Interaction: `click`, `fill`
- Assertions: `check_text`, `check_visible`, `snapshot`
- Capture: `screenshot`, `console_log`, `evaluate` (arbitrary JS)
- Network: `mock_route`, `clear_mocks`
- Quality: `visual_compare` (pixel diff), `a11y_audit` (WCAG), `performance` (Core Web Vitals)

Key params: `session_id` (reuse browser context), `headed` (debug mode), `record_video` (save on failure), `pause_on_failure`.

### 2. `verify_http`
Declarative HTTP assertion tool. Supports JSONPath assertions (`$.data.id`), status code, header, and body substring checks. Variable extraction with `extract` map. Exponential backoff retry.

### 3. `verify_local`
Run shell commands and assert exit code and stdout output. Useful for build checks, CLI tool verification, and file system assertions.

### 4. `verify_ws`
Connect to a WebSocket endpoint, send a sequence of messages, and assert expected response substrings. Measures per-message latency.

### 5. `run_suite`
Execute a YAML-defined test suite. Features:
- DAG dependency resolution via topological sort (Kahn's algorithm)
- Parallel execution for targets in the same `group`
- Conditional execution via `skip_if` / `run_if` expressions
- Variable chaining: `extract` values from HTTP targets flow into subsequent targets as `${var}`
- Failure behavior per target: `abort` (default), `continue`, `skip_rest`
- Regression detection: `compare: true` diffs against the previous cached run
- Auto-generates a Markdown report after each run

### 6. `generate_report`
Produce a Markdown report from an array of verification results. Includes pass/fail summary, per-target analytics (duration, slowest/fastest), and failure analysis section.

### 7. `discover`
Introspect a URL and return structured testable elements. For web pages: forms, buttons, links, inputs, navigation, interactive components, page metadata. For APIs: probes common endpoints and returns discovered paths and response schemas.

## MCP Resources

| URI | Description |
|-----|-------------|
| `session://variables` | Live map of all variables extracted across `verify_http` calls in this session |
| `session://history` | Last 10 verification results from the current session |
| `config://schema` | Full YAML config schema documentation for `run_suite` suites |

## Common Commands

- Build: `npm run build` (runs `tsc`)
- Test: `npm run test` (runs `vitest run`)
- Lint: `npm run lint` (runs `eslint src/`)
- Type check: `npx tsc --noEmit`
- Build + lint: `npm run check`

## Coding Conventions

- **Strict TypeScript** — `noImplicitAny`, prefer typed interfaces over `unknown` casts where feasible
- **No `any` where avoidable** — use type guards (`isConfig`, `isConfigTarget`) for runtime validation
- **Error handling at boundaries** — try/catch in tool handlers in `index.ts`; inner functions throw typed errors
- **Failure intelligence** — all result types include an optional `advice?: FailureAdvice` field, populated by `analyzeFailure()` in `failure-advisor.ts`
- **All hardcoded values in `src/utils/config.ts`** — never scatter magic numbers/paths through tool files
- **Tests colocated** — `src/utils/foo.test.ts` lives next to `src/utils/foo.ts`; use `vi.mock()` for Playwright/fs/external deps
- **ESM throughout** — all imports use `.js` extensions; no CommonJS

## Important Notes

- The MCP server entry point is `build/index.js` after compilation (registered as `function-check` bin)
- Browser sessions are pooled by `session_id`; idle sessions time out after 5 minutes (configurable in `config.ts`)
- Screenshots are written to `screenshots/`, reports to `reports/`, regression cache to `.function-check/cache/`
- Variable substitution (`${var}`) works in any string field of a YAML config target
- `run_suite` topological sort preserves original declaration order within a topological level
- `on_failure` defaults to `abort` for individual sequential targets; parallel group members each have their own `on_failure`
