import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ReportParams } from '../types.js';
import { generateReportMarkdown } from '../utils/reporter.js';
import { collectEnvironmentContext } from '../utils/env-context.js';
import { defaultConfig } from '../utils/config.js';

export interface GenerateReportParams extends ReportParams {
  previous_results?: unknown[];
  include_environment?: boolean;
}

export async function generateReport(params: GenerateReportParams): Promise<{ filePath: string; content: string }> {
  const { title, results, output_path, previous_results, include_environment } = params;

  const date = new Date().toISOString();

  const environment = (include_environment !== false) ? collectEnvironmentContext() : undefined;

  const content = generateReportMarkdown(title, date, results, {
    environment,
    previousResults: previous_results,
  });

  const timestamp = date.replace(/[:.]/g, '-').replace('T', '_').split('Z')[0];
  const filePath = output_path ?? join(defaultConfig.reportsDir, `report-${timestamp}.md`);

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf-8');

  return { filePath, content };
}
