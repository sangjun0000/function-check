import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock playwright and all utilities that touch the filesystem / browser
vi.mock('playwright', () => ({
  chromium: { launch: vi.fn() },
  devices: {},
}));
vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./browser-session.js', () => ({
  getOrCreateSession: vi.fn(),
}));
vi.mock('./visual-regression.js', () => ({
  saveBaseline: vi.fn().mockResolvedValue(undefined),
  compareScreenshot: vi.fn(),
}));
vi.mock('./accessibility-checker.js', () => ({
  auditAccessibility: vi.fn(),
}));
vi.mock('./performance-collector.js', () => ({
  collectPerformanceMetrics: vi.fn(),
}));

import { executeAction } from './playwright.js';
import { saveBaseline, compareScreenshot } from './visual-regression.js';
import { auditAccessibility } from './accessibility-checker.js';
import { collectPerformanceMetrics } from './performance-collector.js';
import type { WebAction } from '../types.js';
import type { Page } from 'playwright';

function makePage(overrides: Partial<Page> = {}): Page {
  const locatorObj = {
    fill: vi.fn().mockResolvedValue(undefined),
    first: vi.fn().mockReturnThis(),
    ariaSnapshot: vi.fn().mockResolvedValue('- heading "Title"'),
  };
  return {
    goto: vi.fn().mockResolvedValue(undefined),
    click: vi.fn().mockResolvedValue(undefined),
    locator: vi.fn().mockReturnValue(locatorObj),
    screenshot: vi.fn().mockResolvedValue(Buffer.from([1, 2, 3])),
    textContent: vi.fn().mockResolvedValue('Hello World'),
    isVisible: vi.fn().mockResolvedValue(true),
    waitForSelector: vi.fn().mockResolvedValue(undefined),
    route: vi.fn().mockResolvedValue(undefined),
    unrouteAll: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    off: vi.fn(),
    evaluate: vi.fn().mockResolvedValue(undefined),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
    context: vi.fn().mockReturnValue({
      newCDPSession: vi.fn().mockResolvedValue({
        send: vi.fn().mockResolvedValue(undefined),
      }),
    }),
    ...overrides,
  } as unknown as Page;
}

describe('executeAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('navigate', () => {
    it('navigates to an absolute URL', async () => {
      const page = makePage();
      const action: WebAction = { type: 'navigate', url: 'https://example.com' };
      const result = await executeAction(page, action, 'https://base.com');
      expect(result.success).toBe(true);
      expect(result.message).toContain('https://example.com');
      expect(vi.mocked(page.goto)).toHaveBeenCalledWith('https://example.com', { waitUntil: 'load' });
    });

    it('resolves a relative URL against baseUrl', async () => {
      const page = makePage();
      const action: WebAction = { type: 'navigate', url: '/about' };
      const result = await executeAction(page, action, 'https://base.com');
      expect(result.success).toBe(true);
      expect(vi.mocked(page.goto)).toHaveBeenCalledWith('https://base.com/about', { waitUntil: 'load' });
    });

    it('returns failure when goto throws', async () => {
      const page = makePage({ goto: vi.fn().mockRejectedValue(new Error('net::ERR_NAME_NOT_RESOLVED')) as never });
      const result = await executeAction(page, { type: 'navigate', url: 'https://bad.url' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('Action failed');
    });
  });

  describe('click', () => {
    it('clicks the given selector', async () => {
      const page = makePage();
      const action: WebAction = { type: 'click', selector: '#btn' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('#btn');
      expect(vi.mocked(page.click)).toHaveBeenCalledWith('#btn', expect.any(Object));
    });

    it('returns failure when selector is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'click' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('requires a selector');
    });

    it('returns failure when click throws', async () => {
      const page = makePage({ click: vi.fn().mockRejectedValue(new Error('Timeout')) as never });
      const result = await executeAction(page, { type: 'click', selector: '.gone' }, '');
      expect(result.success).toBe(false);
    });
  });

  describe('fill', () => {
    it('fills the given selector with value', async () => {
      const page = makePage();
      const action: WebAction = { type: 'fill', selector: '#email', value: 'user@test.com' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('#email');
    });

    it('returns failure when selector is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'fill', value: 'something' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('requires a selector');
    });

    it('fills with empty string when value is not provided', async () => {
      const page = makePage();
      const action: WebAction = { type: 'fill', selector: '#field' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
    });
  });

  describe('screenshot', () => {
    it('takes a screenshot and returns path', async () => {
      const page = makePage();
      const action: WebAction = { type: 'screenshot', name: 'home' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
      expect(result.screenshotPath).toContain('home');
    });

    it('uses default name "screenshot" when name not provided', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'screenshot' }, '');
      expect(result.success).toBe(true);
      expect(result.screenshotPath).toContain('screenshot');
    });
  });

  describe('check_text', () => {
    it('passes when text contains expected', async () => {
      const page = makePage({ textContent: vi.fn().mockResolvedValue('Hello World') as never });
      const action: WebAction = { type: 'check_text', selector: 'h1', expected: 'Hello' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('passed');
    });

    it('fails when text does not contain expected', async () => {
      const page = makePage({ textContent: vi.fn().mockResolvedValue('Goodbye') as never });
      const action: WebAction = { type: 'check_text', selector: 'h1', expected: 'Hello' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(false);
    });

    it('returns failure when selector is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'check_text', expected: 'text' }, '');
      expect(result.success).toBe(false);
    });
  });

  describe('check_visible', () => {
    it('passes when element is visible', async () => {
      const page = makePage({ isVisible: vi.fn().mockResolvedValue(true) as never });
      const result = await executeAction(page, { type: 'check_visible', selector: '#el' }, '');
      expect(result.success).toBe(true);
    });

    it('fails when element is not visible', async () => {
      const page = makePage({ isVisible: vi.fn().mockResolvedValue(false) as never });
      const result = await executeAction(page, { type: 'check_visible', selector: '#hidden' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('not visible');
    });

    it('returns failure when selector is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'check_visible' }, '');
      expect(result.success).toBe(false);
    });
  });

  describe('wait', () => {
    it('waits for selector and passes', async () => {
      const page = makePage({ waitForSelector: vi.fn().mockResolvedValue(undefined) as never });
      const result = await executeAction(page, { type: 'wait', selector: '#spinner' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('appeared');
    });

    it('returns failure when selector is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'wait' }, '');
      expect(result.success).toBe(false);
    });

    it('returns failure when waitForSelector times out', async () => {
      const page = makePage({ waitForSelector: vi.fn().mockRejectedValue(new Error('Timeout')) as never });
      const result = await executeAction(page, { type: 'wait', selector: '#el', timeout: 100 }, '');
      expect(result.success).toBe(false);
    });
  });

  describe('snapshot', () => {
    it('returns accessibility tree snapshot', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'snapshot' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('heading');
    });
  });

  describe('mock_route', () => {
    it('mocks a route with the given pattern', async () => {
      const page = makePage();
      const action: WebAction = { type: 'mock_route', pattern: '**/api/data', status: 200, body: '{}' };
      const result = await executeAction(page, action, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('**/api/data');
      expect(vi.mocked(page.route)).toHaveBeenCalledWith('**/api/data', expect.any(Function));
    });

    it('returns failure when pattern is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'mock_route' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('requires a pattern');
    });
  });

  describe('clear_mocks', () => {
    it('clears all route mocks', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'clear_mocks' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('cleared');
      expect(vi.mocked(page.unrouteAll)).toHaveBeenCalled();
    });
  });

  describe('console_log', () => {
    it('collects no messages when no console events fired', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'console_log', timeout: 0 }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('no console messages');
    });
  });

  describe('evaluate', () => {
    it('evaluates script and returns JSON result', async () => {
      const page = makePage({ evaluate: vi.fn().mockResolvedValue({ title: 'Test' }) as never });
      const result = await executeAction(page, { type: 'evaluate', script: 'document.title' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('title');
    });

    it('returns failure when script is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'evaluate' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('requires a script');
    });
  });

  describe('visual_compare', () => {
    it('returns failure when name is missing', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'visual_compare' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('requires a name');
    });

    it('saves baseline on first run (no baseline found)', async () => {
      const page = makePage();
      vi.mocked(compareScreenshot).mockResolvedValue({
        name: 'hero',
        passed: false,
        error: 'No baseline found for "hero". Run saveBaseline first.',
        differentPixels: 0,
        totalPixels: 0,
        differencePercentage: 0,
        threshold: 0.1,
      });
      const result = await executeAction(page, { type: 'visual_compare', name: 'hero' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('Baseline saved');
      expect(vi.mocked(saveBaseline)).toHaveBeenCalledOnce();
    });

    it('returns passed=true when visual diff passes', async () => {
      const page = makePage();
      vi.mocked(compareScreenshot).mockResolvedValue({
        name: 'hero',
        passed: true,
        differentPixels: 0,
        totalPixels: 1000,
        differencePercentage: 0,
        threshold: 0.1,
        message: 'Visual check passed: 0.0000% difference (threshold: 0.1%)',
      });
      const result = await executeAction(page, { type: 'visual_compare', name: 'hero' }, '');
      expect(result.success).toBe(true);
    });

    it('returns passed=false when visual diff fails', async () => {
      const page = makePage();
      vi.mocked(compareScreenshot).mockResolvedValue({
        name: 'hero',
        passed: false,
        differentPixels: 50,
        totalPixels: 100,
        differencePercentage: 50,
        threshold: 0.1,
        message: 'Visual check FAILED: 50.0000% difference exceeds threshold of 0.1%',
      });
      const result = await executeAction(page, { type: 'visual_compare', name: 'hero' }, '');
      expect(result.success).toBe(false);
    });
  });

  describe('a11y_audit', () => {
    it('returns passed=true when no violations', async () => {
      vi.mocked(auditAccessibility).mockResolvedValue({
        violations: [],
        summary: { critical: 0, serious: 0, moderate: 0, minor: 0, total: 0 },
        ariaSnapshot: '',
        passed: true,
      });
      const page = makePage();
      const result = await executeAction(page, { type: 'a11y_audit' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('0 violation(s)');
    });

    it('returns passed=false when violations exist', async () => {
      vi.mocked(auditAccessibility).mockResolvedValue({
        violations: [{ id: 'img-alt', description: 'Missing alt', severity: 'critical', selector: 'img', wcag: 'WCAG 1.1.1' }],
        summary: { critical: 1, serious: 0, moderate: 0, minor: 0, total: 1 },
        ariaSnapshot: '',
        passed: false,
      });
      const page = makePage();
      const result = await executeAction(page, { type: 'a11y_audit' }, '');
      expect(result.success).toBe(false);
      expect(result.message).toContain('1 violation(s)');
    });
  });

  describe('performance', () => {
    it('returns performance metrics as JSON message', async () => {
      vi.mocked(collectPerformanceMetrics).mockResolvedValue({
        navigationTiming: { domContentLoaded: 500, load: 1200, ttfb: 100 },
        coreWebVitals: { lcp: 800, cls: 0 },
        resources: { count: 10, totalSizeBytes: 200000 },
        longTasksCount: 0,
      });
      const page = makePage();
      const result = await executeAction(page, { type: 'performance' }, '');
      expect(result.success).toBe(true);
      const parsed = JSON.parse(result.message);
      expect(parsed.navigationTiming.ttfb).toBe(100);
    });
  });

  describe('wait_stable', () => {
    it('waits for network idle and DOM stable', async () => {
      const page = makePage();
      const result = await executeAction(page, { type: 'wait_stable' }, '');
      expect(result.success).toBe(true);
      expect(result.message).toContain('stable');
      expect(vi.mocked(page.waitForLoadState)).toHaveBeenCalledWith('networkidle', expect.any(Object));
    });

    it('returns failure when waitForLoadState throws', async () => {
      const page = makePage({
        waitForLoadState: vi.fn().mockRejectedValue(new Error('Timeout exceeded')) as never,
      });
      const result = await executeAction(page, { type: 'wait_stable', timeout: 100 }, '');
      expect(result.success).toBe(false);
    });
  });
});
