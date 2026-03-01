# Function Check MCP — Design Document

**Date:** 2026-02-28
**Status:** Approved

## Overview

소프트웨어의 기능이 정상적으로 작동하는지 자동으로 검증하는 MCP 서버.
웹사이트는 Playwright로 실제 브라우저를 열어 검증하고, 로컬 프로그램은 프로세스를 실행하여 검증한다. 결과는 Markdown 보고서로 생성한다.

## Approach

**Playwright + Shell 하이브리드**

- 웹: Playwright로 실제 브라우저 자동화 (클릭, 입력, 네비게이션, 스크린샷)
- 로컬: Node.js child_process로 명령어 실행 후 stdout/stderr/exit code 수집
- 보고서: Markdown 형식 + 스크린샷 이미지 포함
- 입력: Claude 대화 또는 YAML 설정 파일 모두 지원

## MCP Tools

### 1. `verify_web` — 웹 기능 검증

**Parameters:**
- `url` (string, required): 검증할 URL
- `actions` (array, required): 수행할 동작 목록

**Supported Actions:**
- `navigate` — 페이지 이동
- `click` — 요소 클릭
- `fill` — 입력 필드에 텍스트 입력
- `screenshot` — 현재 화면 스크린샷 캡처
- `check_text` — 특정 요소의 텍스트 확인
- `check_visible` — 요소가 화면에 보이는지 확인
- `wait` — 특정 요소가 나타날 때까지 대기

**Returns:** 각 액션의 성공/실패, 스크린샷 경로, 에러 메시지

### 2. `verify_local` — 로컬 프로그램 검증

**Parameters:**
- `command` (string, required): 실행할 명령어
- `expected_exit_code` (number, optional, default: 0): 기대하는 종료 코드
- `expected_output` (string, optional): stdout에 포함되어야 할 텍스트
- `timeout` (number, optional, default: 30000): 타임아웃 (ms)
- `cwd` (string, optional): 실행 디렉토리

**Returns:** exit code, stdout, stderr, 실행 시간, 성공/실패

### 3. `generate_report` — Markdown 보고서 생성

**Parameters:**
- `title` (string, required): 보고서 제목
- `results` (array, required): verify_web/verify_local 결과 배열
- `output_path` (string, optional): 보고서 저장 경로

**Returns:** 보고서 파일 경로

### 4. `load_config` — YAML 설정 파일 로드

**Parameters:**
- `config_path` (string, required): YAML 설정 파일 경로

**Returns:** 파싱된 검증 계획

## Tech Stack

| Item | Choice | Reason |
|------|--------|--------|
| Language | TypeScript | MCP SDK 공식 지원 |
| MCP SDK | @modelcontextprotocol/sdk | 공식 프레임워크 |
| Web Automation | Playwright | 멀티 브라우저, 안정적 |
| Process Execution | Node.js child_process | 내장 모듈 |
| Config Format | YAML | 읽기 편함 |
| Package Manager | npm | 범용 |

## Project Structure

```
function-check/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts              # MCP 서버 진입점
│   ├── tools/
│   │   ├── verify-web.ts     # verify_web 도구
│   │   ├── verify-local.ts   # verify_local 도구
│   │   ├── generate-report.ts # generate_report 도구
│   │   └── load-config.ts    # load_config 도구
│   ├── types.ts              # 공유 타입 정의
│   └── utils/
│       ├── playwright.ts     # Playwright 헬퍼
│       └── reporter.ts       # 보고서 생성 헬퍼
├── reports/                  # 생성된 보고서 저장
├── screenshots/              # 스크린샷 저장
└── configs/                  # 검증 설정 파일 예시
    └── example.yaml
```

## Config File Example

```yaml
name: "MyApp 기능 검증"
targets:
  - type: web
    name: "로그인 기능"
    url: "https://myapp.com"
    actions:
      - { type: navigate, url: "/login" }
      - { type: fill, selector: "#email", value: "test@test.com" }
      - { type: click, selector: "#submit" }

  - type: local
    name: "CLI 버전 확인"
    command: "myapp --version"
    expected_output: "1.0"
```

## Report Example

```markdown
# Function Check Report
- Date: 2026-02-28
- Target: MyApp v1.0

## Summary: 8/10 passed (80%)

## Web Verification
| # | Action | Result | Screenshot |
|---|--------|--------|------------|
| 1 | Navigate /login | PASS | ![](screenshots/login.png) |

## Local Verification
| # | Command | Exit Code | Result |
|---|---------|-----------|--------|
| 1 | python app.py | 0 | PASS |

## Errors
- Web #3: Button #submit not found (timeout 5000ms)
```
