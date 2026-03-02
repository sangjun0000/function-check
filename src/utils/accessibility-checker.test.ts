import { describe, it, expect, vi } from 'vitest';
import { auditAccessibility } from './accessibility-checker.js';
import type { Page } from 'playwright';

function makePage(evaluateResults: unknown[]): Page {
  let callIndex = 0;
  const page = {
    evaluate: vi.fn().mockImplementation(() => {
      return Promise.resolve(evaluateResults[callIndex++]);
    }),
    locator: vi.fn().mockReturnValue({
      ariaSnapshot: vi.fn().mockResolvedValue('- heading "Hello"'),
    }),
  } as unknown as Page;
  return page;
}

describe('auditAccessibility', () => {
  it('returns passed=true with no violations when page is fully accessible', async () => {
    // evaluate calls in order: lang, imagesWithoutAlt, inputsWithoutLabels, emptyInteractives, missingRoles
    const page = makePage(['en', [], [], [], []]);
    const result = await auditAccessibility(page);
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
    expect(result.summary.total).toBe(0);
  });

  it('reports html-lang violation when lang is empty', async () => {
    const page = makePage(['', [], [], [], []]);
    const result = await auditAccessibility(page);
    const langViolation = result.violations.find((v) => v.id === 'html-lang');
    expect(langViolation).toBeDefined();
    expect(langViolation?.severity).toBe('serious');
    expect(langViolation?.wcag).toBe('WCAG 3.1.1');
  });

  it('reports img-alt violations for each image without alt text', async () => {
    const page = makePage(['en', ['img[src="banner.png"]', '#logo'], [], [], []]);
    const result = await auditAccessibility(page);
    const imgViolations = result.violations.filter((v) => v.id === 'img-alt');
    expect(imgViolations).toHaveLength(2);
    expect(imgViolations[0].severity).toBe('critical');
    expect(imgViolations[0].wcag).toBe('WCAG 1.1.1');
  });

  it('reports label violations for inputs without labels', async () => {
    const page = makePage(['en', [], ['#email', 'input:nth-of-type(2)'], [], []]);
    const result = await auditAccessibility(page);
    const labelViolations = result.violations.filter((v) => v.id === 'label');
    expect(labelViolations).toHaveLength(2);
    expect(labelViolations[0].severity).toBe('critical');
    expect(labelViolations[0].wcag).toBe('WCAG 1.3.1');
  });

  it('reports button-name violation for empty buttons', async () => {
    const page = makePage(['en', [], [], [{ selector: 'button:nth-of-type(1)', type: 'button' }], []]);
    const result = await auditAccessibility(page);
    const btnViolation = result.violations.find((v) => v.id === 'button-name');
    expect(btnViolation).toBeDefined();
    expect(btnViolation?.severity).toBe('serious');
    expect(btnViolation?.wcag).toBe('WCAG 4.1.2');
  });

  it('reports link-name violation for empty links', async () => {
    const page = makePage(['en', [], [], [{ selector: 'a:nth-of-type(1)', type: 'link' }], []]);
    const result = await auditAccessibility(page);
    const linkViolation = result.violations.find((v) => v.id === 'link-name');
    expect(linkViolation).toBeDefined();
    expect(linkViolation?.severity).toBe('serious');
    expect(linkViolation?.wcag).toBe('WCAG 2.4.4');
  });

  it('reports landmark-one-main violation when main is missing', async () => {
    const page = makePage(['en', [], [], [], ['body (missing main landmark)']]);
    const result = await auditAccessibility(page);
    const mainViolation = result.violations.find((v) => v.id === 'landmark-one-main');
    expect(mainViolation).toBeDefined();
    expect(mainViolation?.severity).toBe('moderate');
  });

  it('counts severity levels correctly in summary', async () => {
    // lang missing (serious) + 2 img-alt (critical) + 1 label (critical) + 1 button-name (serious)
    const page = makePage(['', ['img1', 'img2'], ['#input1'], [{ selector: '#btn', type: 'button' }], []]);
    const result = await auditAccessibility(page);
    expect(result.summary.critical).toBe(3);  // 2 img-alt + 1 label
    expect(result.summary.serious).toBe(2);   // html-lang + button-name
    expect(result.summary.total).toBe(5);
  });

  it('sets passed=false when violations are found', async () => {
    const page = makePage(['', [], [], [], []]);
    const result = await auditAccessibility(page);
    expect(result.passed).toBe(false);
  });

  it('includes ariaSnapshot in result', async () => {
    const page = makePage(['en', [], [], [], []]);
    const result = await auditAccessibility(page);
    expect(result.ariaSnapshot).toBe('- heading "Hello"');
  });

  it('sets ariaSnapshot to empty string when ariaSnapshot throws', async () => {
    const page = {
      evaluate: vi.fn()
        .mockResolvedValueOnce('en')
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
      locator: vi.fn().mockReturnValue({
        ariaSnapshot: vi.fn().mockRejectedValue(new Error('not supported')),
      }),
    } as unknown as Page;
    const result = await auditAccessibility(page);
    expect(result.ariaSnapshot).toBe('');
  });
});
