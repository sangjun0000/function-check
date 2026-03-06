import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ReportParams, FeatureChecklistItem } from '../types.js';
import { generateReportMarkdown } from '../utils/reporter.js';
import { collectEnvironmentContext } from '../utils/env-context.js';
import { defaultConfig } from '../utils/config.js';

export interface GenerateReportParams extends ReportParams {
  previous_results?: unknown[];
  include_environment?: boolean;
  checklist?: FeatureChecklistItem[];
}

function generateFeatureTable(checklist: FeatureChecklistItem[]): string {
  const lines: string[] = [];

  lines.push('## Feature Checklist');
  lines.push('');

  // Summary
  const total = checklist.length;
  const passed = checklist.filter((c) => c.status === 'pass').length;
  const failed = checklist.filter((c) => c.status === 'fail').length;
  const skipped = checklist.filter((c) => c.status === 'skip').length;
  const pending = checklist.filter((c) => c.status === 'pending').length;
  const passRate = total > 0 ? ((passed / total) * 100).toFixed(1) : '0.0';

  lines.push(`**Pass Rate: ${passRate}%** (${passed}/${total} passed, ${failed} failed, ${skipped} skipped, ${pending} pending)`);
  lines.push('');

  // Group by page
  const pageGroups = new Map<string, FeatureChecklistItem[]>();
  for (const item of checklist) {
    const page = item.page || 'Unknown';
    if (!pageGroups.has(page)) pageGroups.set(page, []);
    pageGroups.get(page)!.push(item);
  }

  for (const [page, items] of pageGroups) {
    lines.push(`### ${page}`);
    lines.push('');
    lines.push('| # | Feature | Type | Status | Details |');
    lines.push('|---|---------|------|--------|---------|');

    for (const item of items) {
      const statusIcon = item.status === 'pass' ? 'PASS'
        : item.status === 'fail' ? 'FAIL'
        : item.status === 'skip' ? 'SKIP'
        : 'PENDING';
      const details = item.error || (item.duration ? `${item.duration}ms` : '');
      lines.push(`| ${item.id} | ${item.feature} | ${item.type} | ${statusIcon} | ${details} |`);
    }

    lines.push('');
  }

  return lines.join('\n');
}

export async function generateReport(params: GenerateReportParams): Promise<{ filePath: string; content: string }> {
  const { title, results, output_path, previous_results, include_environment, checklist } = params;

  const date = new Date().toISOString();
  const environment = (include_environment !== false) ? collectEnvironmentContext() : undefined;

  let content: string;

  if (checklist && checklist.length > 0) {
    // Feature table format
    const header = `# ${title}\n\n**Date:** ${date}\n\n`;
    const featureTable = generateFeatureTable(checklist);
    const detailedReport = generateReportMarkdown(title, date, results, {
      environment,
      previousResults: previous_results,
    });
    content = header + featureTable + '\n---\n\n## Detailed Results\n\n' + detailedReport;
  } else {
    // Legacy format
    content = generateReportMarkdown(title, date, results, {
      environment,
      previousResults: previous_results,
    });
  }

  const timestamp = date.replace(/[:.]/g, '-').replace('T', '_').split('Z')[0];
  const filePath = output_path ?? join(defaultConfig.reportsDir, `report-${timestamp}.md`);

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf-8');

  return { filePath, content };
}
