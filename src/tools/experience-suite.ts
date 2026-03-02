import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { loadConfig } from './load-config.js';
import { experienceWeb } from './experience-web.js';
import { experienceHttp } from './experience-http.js';
import { experienceLocal } from './experience-local.js';
import { generateExperienceReport } from '../utils/experience-reporter.js';
import type {
  ConfigTarget,
  ExperienceSuiteResult,
  ExperienceSuiteTargetResult,
  ExperienceGrade,
  WebExperienceResult,
  HttpExperienceResult,
  CliExperienceResult,
} from '../types.js';

export interface ExperienceSuiteParams {
  config_path: string;
  output_path?: string;
  audience?: 'technical' | 'executive' | 'both';
}

function computeOverallGrade(results: ExperienceSuiteTargetResult[]): ExperienceGrade {
  const order: ExperienceGrade[] = ['excellent', 'good', 'acceptable', 'poor', 'critical'];
  if (results.length === 0) return 'acceptable';
  let worstIdx = 0;
  for (const r of results) {
    const idx = order.indexOf(r.overallExperience);
    if (idx > worstIdx) worstIdx = idx;
  }
  return order[worstIdx];
}

async function executeExperienceTarget(target: ConfigTarget): Promise<ExperienceSuiteTargetResult> {
  const startTime = Date.now();
  const exp = target.experience ?? {};

  try {
    switch (target.type) {
      case 'web': {
        const result: WebExperienceResult = await experienceWeb({
          url: target.url ?? '',
          actions: target.actions ?? [],
          check_accessibility: exp.check_accessibility ?? true,
          check_performance: exp.check_performance ?? true,
          viewport: exp.viewport,
          expected_load_time: exp.expected_load_time,
        });
        return {
          name: target.name,
          type: 'web',
          overallExperience: result.overallExperience,
          duration: Date.now() - startTime,
          narrative: result.narrative,
          details: result,
        };
      }
      case 'http': {
        const result: HttpExperienceResult = await experienceHttp({
          method: (target.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') ?? 'GET',
          url: target.url ?? '',
          headers: target.headers,
          body: target.body,
          timeout: target.timeout,
          expected_response_time: exp.expected_load_time,
        });
        return {
          name: target.name,
          type: 'http',
          overallExperience: result.overallExperience,
          duration: Date.now() - startTime,
          narrative: result.narrative,
          details: result,
        };
      }
      case 'local': {
        const result: CliExperienceResult = await experienceLocal({
          command: target.command ?? '',
          timeout: target.timeout,
          cwd: target.cwd,
          expected_duration: exp.expected_load_time,
        });
        return {
          name: target.name,
          type: 'local',
          overallExperience: result.overallExperience,
          duration: Date.now() - startTime,
          narrative: result.narrative,
          details: result,
        };
      }
      default: {
        const exhaustive: never = target.type;
        throw new Error(`Unknown target type: ${String(exhaustive)}`);
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      name: target.name,
      type: target.type,
      overallExperience: 'critical',
      duration: Date.now() - startTime,
      narrative: `Experience analysis failed: ${message}`,
      details: {
        command: target.command ?? target.url ?? '',
        performance: { startupTime: 0, totalTime: 0, outputVolume: 0, progressFeedback: false, grade: 'critical' as ExperienceGrade, graded: [] },
        errorExperience: { errorsEncountered: 1, entries: [], overallErrorExperience: 'critical' as ExperienceGrade },
        outputExperience: { isStructured: false, hasColor: false, hasProgressIndicator: false, outputClarity: 'critical' as ExperienceGrade },
        overallExperience: 'critical' as ExperienceGrade,
        narrative: `Experience analysis failed: ${message}`,
      } as CliExperienceResult,
    };
  }
}

// Simple topological sort reused from run-suite pattern
function topologicalSort(targets: ConfigTarget[]): ConfigTarget[] {
  const nameToTarget = new Map<string, ConfigTarget>();
  for (const t of targets) nameToTarget.set(t.name, t);

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const t of targets) {
    inDegree.set(t.name, 0);
    dependents.set(t.name, []);
  }

  for (const t of targets) {
    for (const dep of t.depends_on ?? []) {
      inDegree.set(t.name, (inDegree.get(t.name) ?? 0) + 1);
      dependents.get(dep)!.push(t.name);
    }
  }

  const originalOrder = new Map<string, number>();
  targets.forEach((t, i) => originalOrder.set(t.name, i));

  const queue: string[] = targets
    .filter((t) => inDegree.get(t.name) === 0)
    .map((t) => t.name);

  const sorted: ConfigTarget[] = [];

  while (queue.length > 0) {
    queue.sort((a, b) => (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0));
    const name = queue.shift()!;
    sorted.push(nameToTarget.get(name)!);

    for (const dependent of dependents.get(name) ?? []) {
      const newDegree = (inDegree.get(dependent) ?? 1) - 1;
      inDegree.set(dependent, newDegree);
      if (newDegree === 0) queue.push(dependent);
    }
  }

  return sorted;
}

// Build parallel groups
interface Batch {
  group: string | null;
  targets: ConfigTarget[];
}

function buildBatches(targets: ConfigTarget[]): Batch[] {
  const batches: Batch[] = [];
  let i = 0;

  while (i < targets.length) {
    const t = targets[i];
    const groupName = t.group ?? null;

    if (groupName === null) {
      batches.push({ group: null, targets: [t] });
      i++;
    } else {
      const batchTargets: ConfigTarget[] = [];
      while (i < targets.length && targets[i].group === groupName) {
        batchTargets.push(targets[i]);
        i++;
      }
      batches.push({ group: groupName, targets: batchTargets });
    }
  }

  return batches;
}

export async function experienceSuite(params: ExperienceSuiteParams): Promise<ExperienceSuiteResult> {
  const { config_path, output_path, audience = 'both' } = params;

  const config = await loadConfig(config_path);
  const suiteStart = Date.now();
  const results: ExperienceSuiteTargetResult[] = [];

  const sorted = topologicalSort(config.targets);
  const batches = buildBatches(sorted);

  for (const batch of batches) {
    if (batch.group === null) {
      const result = await executeExperienceTarget(batch.targets[0]);
      results.push(result);
    } else {
      const parallelResults = await Promise.all(
        batch.targets.map((t) => executeExperienceTarget(t)),
      );
      results.push(...parallelResults);
    }
  }

  const suiteDuration = Date.now() - suiteStart;
  const date = new Date().toISOString().split('T')[0];

  // Generate report
  const reportContent = generateExperienceReport(config.name, date, results, { audience });
  const reportPath = output_path ?? `reports/experience-${Date.now()}.md`;

  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, reportContent, 'utf-8');

  return {
    name: config.name,
    totalTargets: results.length,
    duration: suiteDuration,
    results,
    reportPath,
    overallExperience: computeOverallGrade(results),
  };
}
