import type {
  ExperienceGrade,
  ExperienceSuiteTargetResult,
  WebExperienceResult,
  HttpExperienceResult,
  CliExperienceResult,
  GradedMetric,
  FrictionPoint,
  AccessibilityIssue,
} from '../types.js';

// ─── Grade helpers ────────────────────────────────────────────────────────────

export function gradeEmoji(grade: ExperienceGrade): string {
  switch (grade) {
    case 'excellent':  return '\u2705';        // ✅
    case 'good':       return '\ud83d\udfe2';  // 🟢
    case 'acceptable': return '\ud83d\udfe1';  // 🟡
    case 'poor':       return '\ud83d\udfe0';  // 🟠
    case 'critical':   return '\ud83d\udd34';  // 🔴
  }
}

export function computeOverallExperience(results: ExperienceSuiteTargetResult[]): ExperienceGrade {
  if (results.length === 0) return 'acceptable';

  const grades = results.map((r) => r.overallExperience);

  if (grades.some((g) => g === 'critical')) return 'critical';
  if (grades.some((g) => g === 'poor')) return 'poor';

  const counts: Record<ExperienceGrade, number> = {
    excellent: 0,
    good: 0,
    acceptable: 0,
    poor: 0,
    critical: 0,
  };
  for (const g of grades) counts[g]++;

  const total = grades.length;
  if (counts.excellent === total) return 'excellent';
  if ((counts.excellent + counts.good) / total >= 0.7) return 'good';
  if ((counts.excellent + counts.good + counts.acceptable) / total >= 0.7) return 'acceptable';
  return 'acceptable';
}

// ─── Section builders ─────────────────────────────────────────────────────────

function gradedMetricsTable(metrics: GradedMetric[]): string {
  if (metrics.length === 0) return '_No metrics recorded._\n';
  const rows = metrics
    .map(
      (m) =>
        `| ${m.name} | ${m.value} | ${m.unit} | ${gradeEmoji(m.grade)} ${m.grade} |`,
    )
    .join('\n');
  return `| Metric | Value | Unit | Grade |\n|--------|-------|------|-------|\n${rows}\n`;
}

function frictionPointsTable(points: FrictionPoint[]): string {
  if (points.length === 0) return '_No friction points detected._\n';
  const rows = points
    .map(
      (p) =>
        `| ${p.step} | ${p.action} | ${p.issue} | ${p.severity} | ${p.suggestion} |`,
    )
    .join('\n');
  return `| Step | Action | Issue | Severity | Suggestion |\n|------|--------|-------|----------|------------|\n${rows}\n`;
}

function accessibilityTable(issues: AccessibilityIssue[]): string {
  if (issues.length === 0) return '_No accessibility issues found._\n';
  const rows = issues
    .map(
      (i) =>
        `| ${i.rule} | ${i.severity} | \`${i.element}\` | ${i.description} |`,
    )
    .join('\n');
  return `| Rule | Severity | Element | Description |\n|------|----------|---------|-------------|\n${rows}\n`;
}

function errorExperienceSummary(
  analysis: WebExperienceResult['errorExperience'] | HttpExperienceResult['errorExperience'] | CliExperienceResult['errorExperience'],
): string {
  const { errorsEncountered, overallErrorExperience, entries } = analysis;
  const lines: string[] = [
    `**Errors encountered:** ${errorsEncountered}  `,
    `**Overall error experience:** ${gradeEmoji(overallErrorExperience)} ${overallErrorExperience}`,
  ];

  if (entries.length > 0) {
    lines.push('');
    for (const e of entries) {
      const flags: string[] = [];
      if (!e.isUserFriendly) flags.push('not user-friendly');
      if (!e.hasRecoveryGuidance) flags.push('no recovery guidance');
      if (e.containsJargon) flags.push(`jargon: ${e.jargonTerms.join(', ')}`);
      lines.push(
        `- \`${e.source}\` ${gradeEmoji(e.grade)} ${e.grade}${flags.length ? ' — ' + flags.join('; ') : ''}`,
      );
      if (e.suggestion) lines.push(`  _Suggestion: ${e.suggestion}_`);
    }
  }

  return lines.join('\n') + '\n';
}

// ─── Per-type detail sections ─────────────────────────────────────────────────

function webDetailSection(name: string, result: WebExperienceResult): string {
  const { performance, uxFlow, errorExperience, accessibility } = result;
  const sections: string[] = [];

  sections.push(`### ${name} — Web Experience`);
  sections.push(`**URL:** ${result.url}  `);
  sections.push(
    `**Overall:** ${gradeEmoji(result.overallExperience)} ${result.overallExperience}`,
  );
  sections.push('');

  // Performance
  sections.push('#### Performance Metrics');
  sections.push(gradedMetricsTable(performance.graded));
  sections.push(
    `**Perceived speed:** ${gradeEmoji(performance.perceivedSpeed)} ${performance.perceivedSpeed}  `,
  );
  sections.push(
    `**Responsiveness:** ${gradeEmoji(performance.responsiveness)} ${performance.responsiveness}`,
  );
  sections.push('');

  // UX Flow
  sections.push('#### UX Flow');
  sections.push(`**Total steps:** ${uxFlow.totalSteps}  `);
  sections.push(
    `**Average step duration:** ${uxFlow.averageStepDuration.toFixed(0)} ms  `,
  );
  sections.push(
    `**Slowest step:** Step ${uxFlow.slowestStep.step} — "${uxFlow.slowestStep.action}" (${uxFlow.slowestStep.duration} ms)  `,
  );
  sections.push(
    `**Navigation clarity:** ${gradeEmoji(uxFlow.navigationClarity)} ${uxFlow.navigationClarity}  `,
  );
  sections.push(
    `**Feedback quality:** ${gradeEmoji(uxFlow.feedbackQuality)} ${uxFlow.feedbackQuality}  `,
  );
  sections.push(
    `**Overall flow:** ${gradeEmoji(uxFlow.overallFlow)} ${uxFlow.overallFlow}`,
  );
  sections.push('');

  if (uxFlow.frictionPoints.length > 0) {
    sections.push('#### Friction Points');
    sections.push(frictionPointsTable(uxFlow.frictionPoints));
  }

  // Error experience
  sections.push('#### Error Experience');
  sections.push(errorExperienceSummary(errorExperience));

  // Accessibility
  sections.push('#### Accessibility');
  const a11y = accessibility;
  sections.push(`**Overall:** ${gradeEmoji(a11y.overallAccessibility)} ${a11y.overallAccessibility}  `);
  sections.push(`**Keyboard navigable:** ${a11y.keyboardNavigable ? 'Yes' : 'No'}  `);
  sections.push(`**ARIA landmarks:** ${a11y.hasAriaLandmarks ? 'Yes' : 'No'}  `);
  sections.push(`**Images have alt text:** ${a11y.imagesHaveAlt ? 'Yes' : 'No'}  `);
  sections.push(`**Form labels present:** ${a11y.formLabelsPresent ? 'Yes' : 'No'}  `);
  sections.push(`**Color contrast issues:** ${a11y.colorContrastIssues}`);

  if (a11y.issues.length > 0) {
    sections.push('');
    sections.push('##### Accessibility Issues');
    sections.push(accessibilityTable(a11y.issues));
  }

  return sections.join('\n');
}

function httpDetailSection(name: string, result: HttpExperienceResult): string {
  const { performance, errorExperience, developerExperience } = result;
  const sections: string[] = [];

  sections.push(`### ${name} — HTTP Experience`);
  sections.push(`**Endpoint:** ${result.method} ${result.url}  `);
  sections.push(
    `**Overall:** ${gradeEmoji(result.overallExperience)} ${result.overallExperience}`,
  );
  sections.push('');

  // Performance
  sections.push('#### Response Performance');
  sections.push(gradedMetricsTable(performance.graded));
  sections.push(
    `**Compression used:** ${performance.compressionUsed ? 'Yes' : 'No'}  `,
  );
  sections.push(
    `**Performance grade:** ${gradeEmoji(performance.grade)} ${performance.grade}`,
  );
  sections.push('');

  // Developer experience checklist
  sections.push('#### Developer Experience');
  const dx = developerExperience;
  sections.push(`- [${dx.hasDocumentationLink ? 'x' : ' '}] Documentation link in response`);
  sections.push(`- [${dx.responseFormatConsistent ? 'x' : ' '}] Response format consistent`);
  sections.push(`- [${dx.errorFormatStandardized ? 'x' : ' '}] Error format standardized`);
  sections.push(`- [${dx.hasRateLimitHeaders ? 'x' : ' '}] Rate-limit headers present`);
  sections.push(`- [${dx.hasPagination ? 'x' : ' '}] Pagination support`);
  sections.push('');

  // Error experience
  sections.push('#### Error Experience');
  sections.push(errorExperienceSummary(errorExperience));

  return sections.join('\n');
}

function cliDetailSection(name: string, result: CliExperienceResult): string {
  const { performance, errorExperience, outputExperience } = result;
  const sections: string[] = [];

  sections.push(`### ${name} — CLI Experience`);
  sections.push(`**Command:** \`${result.command}\`  `);
  sections.push(
    `**Overall:** ${gradeEmoji(result.overallExperience)} ${result.overallExperience}`,
  );
  sections.push('');

  // Performance
  sections.push('#### Performance Metrics');
  sections.push(gradedMetricsTable(performance.graded));
  sections.push(
    `**Progress feedback:** ${performance.progressFeedback ? 'Yes' : 'No'}  `,
  );
  sections.push(
    `**Performance grade:** ${gradeEmoji(performance.grade)} ${performance.grade}`,
  );
  sections.push('');

  // Output experience checklist
  sections.push('#### Output Experience');
  const ox = outputExperience;
  sections.push(`- [${ox.isStructured ? 'x' : ' '}] Structured output`);
  sections.push(`- [${ox.hasColor ? 'x' : ' '}] Color/styling used`);
  sections.push(`- [${ox.hasProgressIndicator ? 'x' : ' '}] Progress indicator`);
  sections.push(
    `- Output clarity: ${gradeEmoji(ox.outputClarity)} ${ox.outputClarity}`,
  );
  sections.push('');

  // Error experience
  sections.push('#### Error Experience');
  sections.push(errorExperienceSummary(errorExperience));

  return sections.join('\n');
}

// ─── Executive summary helpers ────────────────────────────────────────────────

function buildNarrative(
  overallGrade: ExperienceGrade,
  results: ExperienceSuiteTargetResult[],
): string {
  const total = results.length;
  const criticalCount = results.filter((r) => r.overallExperience === 'critical').length;
  const poorCount = results.filter((r) => r.overallExperience === 'poor').length;
  const excellentCount = results.filter((r) => r.overallExperience === 'excellent').length;

  const gradeLabel =
    overallGrade === 'excellent' ? 'excellent'
    : overallGrade === 'good' ? 'good'
    : overallGrade === 'acceptable' ? 'acceptable but improvable'
    : overallGrade === 'poor' ? 'below expectations'
    : 'critically deficient';

  let para = `This report covers ${total} target${total !== 1 ? 's' : ''} evaluated for user experience quality. `;
  para += `The overall experience is rated **${gradeLabel}** (${gradeEmoji(overallGrade)} ${overallGrade}). `;

  if (criticalCount > 0) {
    para += `${criticalCount} target${criticalCount !== 1 ? 's require' : ' requires'} immediate attention due to critical experience failures. `;
  }
  if (poorCount > 0) {
    para += `${poorCount} target${poorCount !== 1 ? 's show' : ' shows'} poor experience that should be addressed soon. `;
  }
  if (excellentCount > 0) {
    para += `${excellentCount} target${excellentCount !== 1 ? 's deliver' : ' delivers'} an excellent experience and can serve as a benchmark. `;
  }
  if (criticalCount === 0 && poorCount === 0 && overallGrade !== 'excellent') {
    para += 'No critical issues were found, but there is measurable room for improvement. ';
  }

  return para.trim();
}

function keyFindingForTarget(result: ExperienceSuiteTargetResult): string {
  const d = result.details;

  // Pull the lowest-graded metric name if available
  const graded: GradedMetric[] =
    'performance' in d && d.performance.graded ? d.performance.graded : [];

  const worst = graded
    .slice()
    .sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade))[0];

  if (worst && (worst.grade === 'critical' || worst.grade === 'poor')) {
    return `${worst.name} is ${worst.grade} (${worst.value} ${worst.unit})`;
  }

  if (result.overallExperience === 'excellent') {
    return 'All metrics within excellent range';
  }

  // Fall back to narrative excerpt
  const excerpt = result.narrative.slice(0, 80).replace(/\n/g, ' ');
  return excerpt.length < result.narrative.length ? excerpt + '…' : excerpt;
}

function gradeOrder(g: ExperienceGrade): number {
  return { critical: 0, poor: 1, acceptable: 2, good: 3, excellent: 4 }[g];
}

function topIssues(results: ExperienceSuiteTargetResult[], count = 3): string[] {
  const issues: Array<{ priority: number; text: string }> = [];

  for (const r of results) {
    const d = r.details;

    // Friction points (web)
    if ('uxFlow' in d) {
      for (const fp of (d as WebExperienceResult).uxFlow.frictionPoints) {
        issues.push({
          priority: fp.severity === 'high' ? 0 : fp.severity === 'medium' ? 1 : 2,
          text: `[${r.name}] ${fp.issue} (step ${fp.step}: ${fp.action})`,
        });
      }
    }

    // Accessibility critical issues (web)
    if ('accessibility' in d) {
      for (const ai of (d as WebExperienceResult).accessibility.issues) {
        if (ai.severity === 'critical' || ai.severity === 'serious') {
          issues.push({
            priority: ai.severity === 'critical' ? 0 : 1,
            text: `[${r.name}] Accessibility: ${ai.description} (${ai.rule})`,
          });
        }
      }
    }

    // Worst graded metric across all types
    const graded: GradedMetric[] =
      'performance' in d && d.performance.graded ? d.performance.graded : [];
    for (const m of graded) {
      if (m.grade === 'critical' || m.grade === 'poor') {
        issues.push({
          priority: m.grade === 'critical' ? 0 : 1,
          text: `[${r.name}] ${m.name} is ${m.grade}: ${m.value} ${m.unit} — ${m.explanation}`,
        });
      }
    }
  }

  issues.sort((a, b) => a.priority - b.priority);

  const unique = Array.from(new Map(issues.map((i) => [i.text, i])).values());
  return unique.slice(0, count).map((i) => i.text);
}

// ─── Main export ──────────────────────────────────────────────────────────────

export function generateExperienceReport(
  title: string,
  date: string,
  results: ExperienceSuiteTargetResult[],
  options: { audience?: 'technical' | 'executive' | 'both' } = {},
): string {
  const { audience = 'both' } = options;
  const overallGrade = computeOverallExperience(results);
  const lines: string[] = [];

  // ── Header ──────────────────────────────────────────────────────────────────
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`**Date:** ${date}  `);
  lines.push(`**Targets evaluated:** ${results.length}  `);
  lines.push(
    `**Overall experience:** ${gradeEmoji(overallGrade)} ${overallGrade}`,
  );
  lines.push('');
  lines.push('---');
  lines.push('');

  // ── Executive Summary ────────────────────────────────────────────────────────
  if (audience === 'executive' || audience === 'both') {
    lines.push('## Executive Summary');
    lines.push('');
    lines.push(buildNarrative(overallGrade, results));
    lines.push('');

    // Scorecard table
    lines.push('### Experience Scorecard');
    lines.push('');
    lines.push('| Target | Experience | Key Finding |');
    lines.push('|--------|------------|-------------|');
    for (const r of results) {
      const emoji = gradeEmoji(r.overallExperience);
      const finding = keyFindingForTarget(r);
      lines.push(`| ${r.name} | ${emoji} ${r.overallExperience} | ${finding} |`);
    }
    lines.push('');

    // Key findings
    const issues = topIssues(results);
    if (issues.length > 0) {
      lines.push('### Key Findings');
      lines.push('');
      for (const issue of issues) {
        lines.push(`- ${issue}`);
      }
      lines.push('');
    }

    lines.push('---');
    lines.push('');
  }

  // ── Per-target detail sections ───────────────────────────────────────────────
  if (audience === 'technical' || audience === 'both') {
    lines.push('## Detailed Results');
    lines.push('');

    for (const result of results) {
      const d = result.details;

      // Narrative from the experience engine
      lines.push(`> ${result.narrative}`);
      lines.push('');

      if ('uxFlow' in d) {
        // Web
        lines.push(webDetailSection(result.name, d as WebExperienceResult));
      } else if ('developerExperience' in d) {
        // HTTP
        lines.push(httpDetailSection(result.name, d as HttpExperienceResult));
      } else {
        // CLI
        lines.push(cliDetailSection(result.name, d as CliExperienceResult));
      }

      lines.push('');
      lines.push('---');
      lines.push('');
    }
  }

  return lines.join('\n');
}
