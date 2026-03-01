import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ReportParams } from '../types.js';
import { generateReportMarkdown } from '../utils/reporter.js';

export async function generateReport(params: ReportParams): Promise<{ filePath: string; content: string }> {
  const { title, results, output_path } = params;

  const date = new Date().toISOString();
  const content = generateReportMarkdown(title, date, results);

  const timestamp = date.replace(/[:.]/g, '-').replace('T', '_').split('Z')[0];
  const filePath = output_path ?? join('reports', `report-${timestamp}.md`);

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf-8');

  return { filePath, content };
}
