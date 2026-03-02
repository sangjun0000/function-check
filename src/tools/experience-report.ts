import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { generateExperienceReport } from '../utils/experience-reporter.js';
import type { ExperienceSuiteTargetResult } from '../types.js';

export interface ExperienceReportParams {
  title: string;
  results: ExperienceSuiteTargetResult[];
  output_path?: string;
  audience?: 'technical' | 'executive' | 'both';
}

export async function experienceReport(params: ExperienceReportParams): Promise<{ filePath: string; content: string }> {
  const { title, results, output_path, audience = 'both' } = params;

  const date = new Date().toISOString().split('T')[0];
  const content = generateExperienceReport(title, date, results, { audience });

  const filePath = output_path ?? `reports/experience-${Date.now()}.md`;

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf-8');

  return { filePath, content };
}
