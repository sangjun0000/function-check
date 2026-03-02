import { executeHttpRequest } from '../utils/http-client.js';
import { gradeHttpPerformance } from '../utils/performance-collector.js';
import { analyzeErrorExperience, analyzeHttpErrorResponse } from '../utils/error-analyzer.js';
import type { HttpExperienceResult, ExperienceGrade } from '../types.js';

export interface ExperienceHttpParams {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
  expected_response_time?: number;
}

function gradeOverallHttp(
  perfGrade: ExperienceGrade,
  errorGrade: ExperienceGrade,
): ExperienceGrade {
  const order: ExperienceGrade[] = ['excellent', 'good', 'acceptable', 'poor', 'critical'];
  return order[Math.max(order.indexOf(perfGrade), order.indexOf(errorGrade))];
}

function generateHttpNarrative(result: Omit<HttpExperienceResult, 'narrative'>): string {
  const lines: string[] = [];

  lines.push(`The API endpoint ${result.method} ${result.url} was evaluated from a developer experience perspective.`);
  lines.push(`Response time was ${result.performance.responseTime}ms (rated ${result.performance.grade}).`);

  if (result.performance.compressionUsed) {
    lines.push('Response compression was enabled, which is good for payload delivery.');
  }

  const dx = result.developerExperience;
  const positives: string[] = [];
  const negatives: string[] = [];

  if (dx.responseFormatConsistent) positives.push('consistent response format');
  else negatives.push('inconsistent response format');

  if (dx.errorFormatStandardized) positives.push('standardized error format');
  else negatives.push('non-standardized error format');

  if (dx.hasRateLimitHeaders) positives.push('rate limit headers present');
  if (dx.hasDocumentationLink) positives.push('documentation link available');
  if (dx.hasPagination) positives.push('pagination support');

  if (positives.length > 0) {
    lines.push(`Positive aspects: ${positives.join(', ')}.`);
  }
  if (negatives.length > 0) {
    lines.push(`Areas for improvement: ${negatives.join(', ')}.`);
  }

  lines.push(`Overall developer experience: ${result.overallExperience}.`);
  return lines.join(' ');
}

export async function experienceHttp(params: ExperienceHttpParams): Promise<HttpExperienceResult> {
  const { method = 'GET', url, headers, body, timeout, expected_response_time } = params;

  const httpResult = await executeHttpRequest({
    method,
    url,
    headers,
    body,
    timeout,
  });

  // Performance grading
  const ttfb = httpResult.duration > 0 ? Math.round(httpResult.duration * 0.3) : 0;
  const payloadSize = httpResult.body ? Buffer.byteLength(httpResult.body, 'utf-8') : 0;
  const compressionUsed = httpResult.headers?.['content-encoding'] !== undefined;

  const performance = gradeHttpPerformance(
    httpResult.duration,
    ttfb,
    payloadSize,
    compressionUsed,
    expected_response_time,
  );

  // Error experience analysis
  const errors: Array<{ source: string; message: string }> = [];
  if (!httpResult.success) {
    const errorEntry = analyzeHttpErrorResponse(
      httpResult.status ?? 0,
      httpResult.body ?? '',
      httpResult.headers ?? {},
    );
    errors.push({ source: errorEntry.source, message: errorEntry.rawMessage });
  }
  const errorExperience = analyzeErrorExperience(errors);

  // Developer experience analysis
  let responseFormatConsistent = false;
  let errorFormatStandardized = false;
  let hasDocumentationLink = false;
  let hasRateLimitHeaders = false;
  let hasPagination = false;

  if (httpResult.body) {
    try {
      const parsed = JSON.parse(httpResult.body);
      responseFormatConsistent = typeof parsed === 'object' && parsed !== null;
      if (!httpResult.success && responseFormatConsistent) {
        errorFormatStandardized = 'error' in parsed || 'message' in parsed || 'errors' in parsed;
      } else {
        errorFormatStandardized = true;
      }
      // Check for pagination hints
      hasPagination = 'page' in parsed || 'total' in parsed || 'next' in parsed || 'cursor' in parsed;
    } catch {
      responseFormatConsistent = false;
    }
  }

  const respHeaders = httpResult.headers ?? {};
  hasRateLimitHeaders = 'x-ratelimit-limit' in respHeaders ||
    'x-rate-limit-limit' in respHeaders ||
    'ratelimit-limit' in respHeaders;
  hasDocumentationLink = 'link' in respHeaders ||
    (httpResult.body?.includes('docs') ?? false) ||
    (httpResult.body?.includes('documentation') ?? false);

  const overallExperience = gradeOverallHttp(performance.grade, errorExperience.overallErrorExperience);

  const partial = {
    method,
    url,
    performance,
    errorExperience,
    developerExperience: {
      hasDocumentationLink,
      responseFormatConsistent,
      errorFormatStandardized,
      hasRateLimitHeaders,
      hasPagination,
    },
    overallExperience,
  };

  return {
    ...partial,
    narrative: generateHttpNarrative(partial),
  };
}
