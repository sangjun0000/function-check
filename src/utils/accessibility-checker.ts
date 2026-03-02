import type { Page } from 'playwright';
import type { A11yViolation, A11yAuditResult } from '../types.js';

export async function auditAccessibility(page: Page): Promise<A11yAuditResult> {
  const violations: A11yViolation[] = [];

  // Check missing lang attribute on <html>
  const lang = await page.evaluate(() => document.documentElement.lang || '');
  if (!lang) {
    violations.push({
      id: 'html-lang',
      description: 'Missing lang attribute on <html> element',
      severity: 'serious',
      selector: 'html',
      wcag: 'WCAG 3.1.1',
    });
  }

  // Check images missing alt text
  const imagesWithoutAlt = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('img')).filter((img) => !img.alt && !img.getAttribute('aria-label') && !img.getAttribute('aria-labelledby')).map((img) => {
      const id = img.id ? `#${img.id}` : img.src ? `img[src="${img.getAttribute('src')}"]` : 'img';
      return id;
    });
  });
  for (const selector of imagesWithoutAlt) {
    violations.push({
      id: 'img-alt',
      description: 'Image missing alt text',
      severity: 'critical',
      selector,
      wcag: 'WCAG 1.1.1',
    });
  }

  // Check form inputs missing labels
  const inputsWithoutLabels = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => {
      const input = el as HTMLInputElement;
      const type = input.type?.toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') return false;
      const hasLabel = !!document.querySelector(`label[for="${input.id}"]`);
      const hasAriaLabel = !!input.getAttribute('aria-label');
      const hasAriaLabelledBy = !!input.getAttribute('aria-labelledby');
      const hasTitle = !!input.title;
      const isWrappedInLabel = !!input.closest('label');
      return !hasLabel && !hasAriaLabel && !hasAriaLabelledBy && !hasTitle && !isWrappedInLabel;
    });
    return inputs.map((el, i) => {
      const input = el as HTMLInputElement;
      return input.id ? `#${input.id}` : `${el.tagName.toLowerCase()}:nth-of-type(${i + 1})`;
    });
  });
  for (const selector of inputsWithoutLabels) {
    violations.push({
      id: 'label',
      description: 'Form input missing associated label',
      severity: 'critical',
      selector,
      wcag: 'WCAG 1.3.1',
    });
  }

  // Check empty buttons/links
  const emptyInteractives = await page.evaluate(() => {
    const results: { selector: string; type: string }[] = [];
    document.querySelectorAll('button').forEach((btn, i) => {
      const text = btn.textContent?.trim() || '';
      const hasAriaLabel = !!btn.getAttribute('aria-label');
      const hasAriaLabelledBy = !!btn.getAttribute('aria-labelledby');
      const hasTitle = !!btn.title;
      if (!text && !hasAriaLabel && !hasAriaLabelledBy && !hasTitle) {
        results.push({ selector: btn.id ? `#${btn.id}` : `button:nth-of-type(${i + 1})`, type: 'button' });
      }
    });
    document.querySelectorAll('a').forEach((a, i) => {
      const text = a.textContent?.trim() || '';
      const hasAriaLabel = !!a.getAttribute('aria-label');
      const hasTitle = !!a.title;
      if (!text && !hasAriaLabel && !hasTitle) {
        results.push({ selector: a.id ? `#${a.id}` : `a:nth-of-type(${i + 1})`, type: 'link' });
      }
    });
    return results;
  });
  for (const { selector, type } of emptyInteractives) {
    violations.push({
      id: type === 'button' ? 'button-name' : 'link-name',
      description: `Empty ${type} with no accessible text`,
      severity: 'serious',
      selector,
      wcag: type === 'button' ? 'WCAG 4.1.2' : 'WCAG 2.4.4',
    });
  }

  // Check missing ARIA roles where expected
  const missingRoles = await page.evaluate(() => {
    const results: string[] = [];
    // Check for main content landmark
    if (!document.querySelector('main') && !document.querySelector('[role="main"]')) {
      results.push('body (missing main landmark)');
    }
    return results;
  });
  for (const selector of missingRoles) {
    violations.push({
      id: 'landmark-one-main',
      description: 'Page missing main landmark',
      severity: 'moderate',
      selector,
      wcag: 'WCAG 1.3.6',
    });
  }

  // Try aria snapshot as supplemental data
  let ariaSnapshot = '';
  try {
    ariaSnapshot = await page.locator('body').ariaSnapshot();
  } catch {
    // Not all pages support ariaSnapshot
  }

  const critical = violations.filter((v) => v.severity === 'critical').length;
  const serious = violations.filter((v) => v.severity === 'serious').length;
  const moderate = violations.filter((v) => v.severity === 'moderate').length;
  const minor = violations.filter((v) => v.severity === 'minor').length;

  return {
    violations,
    summary: { critical, serious, moderate, minor, total: violations.length },
    ariaSnapshot,
    passed: violations.length === 0,
  };
}
