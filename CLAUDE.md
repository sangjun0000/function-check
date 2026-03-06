# CLAUDE.md

## Project Overview

function-check v8.0.0 — AI-native QA verification platform. MCP server providing tools for comprehensive feature-level testing of web applications, HTTP APIs, CLI commands, and WebSocket endpoints. The core philosophy: **every feature must be individually discovered, tested, and reported in a checklist-style feature table.**

### Design Philosophy

When a user says "기능 점검해" (check functionality), function-check must behave like a QA engineer with a checklist — not a developer who opens a page and says "it loads":

1. **Discover ALL features** — crawl the entire site, find every page, button, form, link
2. **Generate a feature checklist** — organized by page/feature group
3. **Verify each feature** — actually click, fill, submit, and check the result
4. **Produce a feature table** — pass/fail for every single feature with error details

## Tech Stack

- TypeScript (strict mode), Node.js ESM (`"type": "module"`)
- Playwright — browser automation for `verify_web`
- Vitest — test runner (all tests colocated with source as `*.test.ts`)
- `@modelcontextprotocol/sdk` — MCP server/transport primitives
- `jsonpath-plus` — JSONPath assertions in `verify_http`
- `yaml` — YAML config parsing for `run_suite`
- ESLint + `typescript-eslint` — linting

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
│   ├── generate-report.ts          # Feature table + Markdown report generation
│   └── discover.ts                 # Site-wide crawling, feature discovery, checklist generation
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
    ├── reporter.ts                 # Report content builder (Markdown formatting, feature table)
    └── env-context.ts              # OS/Node/git environment snapshot for suite reports
```

## Tools (7)

### 1. `discover`
**Site-wide feature discovery and checklist generation.**
- Crawls all linked pages from the starting URL (depth-limited, same-origin)
- For each page: discovers forms, buttons, links, inputs, navigation, interactive components
- Groups elements into **feature units** (e.g., "Login Form", "Search", "Cart")
- Outputs a structured **feature checklist** that AI agents use to plan verification
- Waits for SPA rendering (`networkidle`) before scanning
- For APIs: probes common endpoints and returns discovered paths

### 2. `verify_web`
**Strict browser-based verification.**
- Supports 16 action types (navigate, click, fill, check_text, etc.)
- **Strict by default**: navigate detects HTTP error responses (4xx/5xx)
- **Auto-collects page errors**: uncaught JS exceptions are captured and reported
- **Console error tracking**: browser console errors included in results
- Key params: `session_id`, `headed`, `record_video`, `pause_on_failure`

### 3. `verify_http`
**Strict HTTP assertion tool.**
- **Fails on 4xx/5xx by default** even without explicit assertions (configurable via `strict: false`)
- JSONPath assertions, status code, header, body substring checks
- Variable extraction with `extract` map
- Exponential backoff retry

### 4. `verify_local`
Run shell commands and assert exit code and stdout output.

### 5. `verify_ws`
WebSocket connect/send/assert with latency measurement.

### 6. `run_suite`
Execute a YAML-defined test suite with DAG orchestration.

### 7. `generate_report`
**Feature table report generation.**
- Primary output: **feature checklist table** with pass/fail per feature
- Includes error details, duration, and failure analysis
- Format: `| # | Feature | Status | Details |`

## Strict Verification Rules

These rules prevent false positives:

1. **verify_http without assertions**: still fails on status >= 400
2. **verify_web navigate**: checks HTTP response status, fails on 4xx/5xx
3. **verify_web**: auto-captures `pageerror` events (uncaught JS exceptions)
4. **discover**: uses `networkidle` to wait for SPA rendering
5. **All results**: include response body/status for AI agent inspection

## Common Commands

- Build: `npm run build` (runs `tsc`)
- Test: `npm run test` (runs `vitest run`)
- Lint: `npm run lint` (runs `eslint src/`)
- Type check: `npx tsc --noEmit`
- Build + lint: `npm run check`

## Coding Conventions

- **Strict TypeScript** — `noImplicitAny`, prefer typed interfaces over `unknown` casts where feasible
- **No `any` where avoidable** — use type guards for runtime validation
- **Error handling at boundaries** — try/catch in tool handlers in `index.ts`; inner functions throw typed errors
- **Failure intelligence** — all result types include an optional `advice?: FailureAdvice` field
- **All hardcoded values in `src/utils/config.ts`** — never scatter magic numbers
- **Tests colocated** — `src/utils/foo.test.ts` lives next to `src/utils/foo.ts`
- **ESM throughout** — all imports use `.js` extensions; no CommonJS

## Important Notes

- The MCP server entry point is `build/index.js` after compilation
- Browser sessions are pooled by `session_id`; idle sessions time out after 5 minutes
- Screenshots: `screenshots/`, reports: `reports/`, cache: `.function-check/cache/`
- Variable substitution (`${var}`) works in any string field
- `on_failure` defaults to `abort` for sequential targets
