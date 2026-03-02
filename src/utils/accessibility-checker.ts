import type { Page } from 'playwright';
import type { AccessibilityIssue, AccessibilityEvaluation, ExperienceGrade } from '../types.js';

// ─── WCAG color contrast helpers (run in Node, not in browser) ───────────────

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Parse "rgb(r, g, b)" or "rgba(r, g, b, a)" → [r, g, b] or null. */
function parseRgb(css: string): [number, number, number] | null {
  const m = css.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
}

// ─── Grading ─────────────────────────────────────────────────────────────────

function gradeAccessibility(issues: AccessibilityIssue[]): ExperienceGrade {
  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const seriousCount = issues.filter((i) => i.severity === 'serious').length;
  const total = issues.length;

  if (total === 0) return 'excellent';
  if (criticalCount >= 2) return 'critical';
  if (criticalCount === 1) return 'poor';
  if (total > 10) return 'critical';
  if (seriousCount >= 1 || total >= 6) return 'poor';
  if (total >= 3) return 'acceptable';
  return 'good';
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function evaluateAccessibility(page: Page): Promise<AccessibilityEvaluation> {
  const issues: AccessibilityIssue[] = [];

  // ── a) ARIA landmarks ──────────────────────────────────────────────────────
  const landmarkResult = await page.evaluate(() => {
    const selectors = [
      '[role="banner"]',
      '[role="navigation"]',
      '[role="main"]',
      '[role="contentinfo"]',
      'header',
      'nav',
      'main',
      'footer',
    ];
    const found: string[] = [];
    for (const sel of selectors) {
      if (document.querySelector(sel)) found.push(sel);
    }
    const hasMain =
      !!document.querySelector('main') || !!document.querySelector('[role="main"]');
    return { found, hasMain };
  });

  const hasAriaLandmarks = landmarkResult.hasMain;
  if (!hasAriaLandmarks) {
    issues.push({
      rule: 'landmark-main',
      severity: 'serious',
      element: 'document',
      description: 'Page is missing a <main> element or [role="main"] landmark.',
      impact: 'Screen reader users cannot jump directly to the main content area.',
    });
  }

  // ── b) Images alt text ────────────────────────────────────────────────────
  const imgResults = await page.evaluate(() => {
    const offenders: { outerHTML: string }[] = [];
    const imgs = document.querySelectorAll<HTMLImageElement>('img:not([alt]), img[alt=""]');
    imgs.forEach((img, idx) => {
      if (idx < 10) {
        const tag = img.outerHTML.slice(0, 120);
        offenders.push({ outerHTML: tag });
      }
    });
    return { count: imgs.length, offenders };
  });

  const imagesHaveAlt = imgResults.count === 0;
  for (const { outerHTML } of imgResults.offenders) {
    issues.push({
      rule: 'image-alt',
      severity: 'serious',
      element: outerHTML,
      description: 'Image is missing a descriptive alt attribute.',
      impact: 'Screen reader users receive no information about this image.',
    });
  }
  // If more than 10 offenders, add a summary issue for the remainder.
  if (imgResults.count > 10) {
    issues.push({
      rule: 'image-alt',
      severity: 'moderate',
      element: 'multiple images',
      description: `${imgResults.count - 10} additional images are missing alt text (beyond first 10 listed).`,
      impact: 'Screen reader users cannot access these image descriptions.',
    });
  }

  // ── c) Form labels ────────────────────────────────────────────────────────
  const formResult = await page.evaluate(() => {
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input:not([type="hidden"]):not([type="submit"]):not([type="button"])'
      )
    );
    const unlabeled: { outerHTML: string }[] = [];

    for (const input of inputs) {
      let hasLabel = false;

      // Explicit label via id
      if (input.id) {
        hasLabel = !!document.querySelector(`label[for="${input.id}"]`);
      }

      // Wrapping label
      if (!hasLabel) {
        hasLabel = !!input.closest('label');
      }

      // aria-label or aria-labelledby
      if (!hasLabel) {
        hasLabel =
          input.hasAttribute('aria-label') || input.hasAttribute('aria-labelledby');
      }

      if (!hasLabel && unlabeled.length < 10) {
        unlabeled.push({ outerHTML: input.outerHTML.slice(0, 120) });
      }
    }

    return { totalInputs: inputs.length, unlabeled };
  });

  const formLabelsPresent = formResult.unlabeled.length === 0;
  for (const { outerHTML } of formResult.unlabeled) {
    issues.push({
      rule: 'label',
      severity: 'critical',
      element: outerHTML,
      description: 'Form input is missing an associated label.',
      impact: 'Screen reader users cannot identify the purpose of this input field.',
    });
  }

  // ── d) Color contrast ────────────────────────────────────────────────────
  const colorSamples = await page.evaluate(() => {
    const textTags = ['p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'li', 'td', 'th', 'label', 'button'];
    const elements: Element[] = [];
    for (const tag of textTags) {
      const found = document.querySelectorAll(tag);
      found.forEach((el) => {
        if (elements.length < 50 && el.textContent?.trim()) elements.push(el);
      });
      if (elements.length >= 50) break;
    }

    return elements.map((el) => {
      const style = window.getComputedStyle(el);
      return {
        color: style.color,
        backgroundColor: style.backgroundColor,
        tag: el.tagName.toLowerCase(),
        text: (el.textContent ?? '').trim().slice(0, 40),
      };
    });
  });

  let colorContrastIssues = 0;
  for (const sample of colorSamples) {
    const fg = parseRgb(sample.color);
    const bg = parseRgb(sample.backgroundColor);
    if (!fg || !bg) continue;

    // Skip fully transparent backgrounds (alpha = 0 shows as 0,0,0,0 → black, skip)
    const isTransparentBg = sample.backgroundColor.includes('rgba') &&
      sample.backgroundColor.endsWith(', 0)');
    if (isTransparentBg) continue;

    const fgL = relativeLuminance(...fg);
    const bgL = relativeLuminance(...bg);
    const ratio = contrastRatio(fgL, bgL);

    if (ratio < 4.5) {
      colorContrastIssues++;
      if (issues.filter((i) => i.rule === 'color-contrast').length < 10) {
        issues.push({
          rule: 'color-contrast',
          severity: ratio < 3 ? 'serious' : 'moderate',
          element: `<${sample.tag}> "${sample.text}"`,
          description: `Contrast ratio ${ratio.toFixed(2)}:1 is below WCAG AA threshold of 4.5:1.`,
          impact: 'Low contrast text is hard to read for users with low vision or color blindness.',
        });
      }
    }
  }

  // ── e) Keyboard navigability ─────────────────────────────────────────────
  const keyboardResult = await page.evaluate(() => {
    // Elements with tabindex < -1 (tabindex=-1 is legitimate; anything lower is not standard)
    const badTabindex = document.querySelectorAll('[tabindex]');
    const violations: { outerHTML: string; tabindex: string }[] = [];

    badTabindex.forEach((el) => {
      const val = parseInt(el.getAttribute('tabindex') ?? '0', 10);
      if (val < -1) {
        violations.push({
          outerHTML: el.outerHTML.slice(0, 120),
          tabindex: String(val),
        });
      }
    });

    // Interactive elements that should be focusable but lack tabindex and are not natively focusable
    const interactiveRoles = ['button', 'link', 'menuitem', 'tab', 'option', 'checkbox', 'radio'];
    const nativeFocusable = new Set(['a', 'button', 'input', 'select', 'textarea']);
    const nonFocusable: { outerHTML: string }[] = [];

    interactiveRoles.forEach((role) => {
      document.querySelectorAll(`[role="${role}"]`).forEach((el) => {
        const tag = el.tagName.toLowerCase();
        const hasTabindex = el.hasAttribute('tabindex');
        if (!nativeFocusable.has(tag) && !hasTabindex) {
          nonFocusable.push({ outerHTML: el.outerHTML.slice(0, 120) });
        }
      });
    });

    return { violations, nonFocusable };
  });

  const keyboardNavigable =
    keyboardResult.violations.length === 0 && keyboardResult.nonFocusable.length === 0;

  for (const v of keyboardResult.violations.slice(0, 5)) {
    issues.push({
      rule: 'tabindex',
      severity: 'serious',
      element: v.outerHTML,
      description: `Element has tabindex="${v.tabindex}" which is below the valid minimum of -1.`,
      impact: 'This element is unreachable via keyboard navigation.',
    });
  }

  for (const v of keyboardResult.nonFocusable.slice(0, 5)) {
    issues.push({
      rule: 'keyboard-focusable',
      severity: 'critical',
      element: v.outerHTML,
      description: 'Interactive ARIA role element is not keyboard-focusable (missing tabindex or native focusable tag).',
      impact: 'Keyboard-only users cannot interact with this element.',
    });
  }

  // ── Grade and return ─────────────────────────────────────────────────────
  const overallAccessibility = gradeAccessibility(issues);

  return {
    issues,
    keyboardNavigable,
    hasAriaLandmarks,
    imagesHaveAlt,
    formLabelsPresent,
    colorContrastIssues,
    overallAccessibility,
  };
}
