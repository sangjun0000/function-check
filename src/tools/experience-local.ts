import { spawn } from 'node:child_process';
import { gradeCliPerformance } from '../utils/performance-collector.js';
import { analyzeErrorExperience, analyzeCliError } from '../utils/error-analyzer.js';
import type { CliExperienceResult, ExperienceGrade } from '../types.js';

export interface ExperienceLocalParams {
  command: string;
  timeout?: number;
  cwd?: string;
  expected_duration?: number;
}

const DEFAULT_TIMEOUT = 30000;

function gradeOverallCli(
  perfGrade: ExperienceGrade,
  errorGrade: ExperienceGrade,
  outputGrade: ExperienceGrade,
): ExperienceGrade {
  const order: ExperienceGrade[] = ['excellent', 'good', 'acceptable', 'poor', 'critical'];
  return order[Math.max(order.indexOf(perfGrade), order.indexOf(errorGrade), order.indexOf(outputGrade))];
}

function analyzeOutput(stdout: string): {
  isStructured: boolean;
  hasColor: boolean;
  hasProgressIndicator: boolean;
  outputClarity: ExperienceGrade;
} {
  const isStructured = isJsonOutput(stdout) || isTableOutput(stdout);
  // ANSI escape sequences
  const hasColor = /\x1b\[[\d;]*m/.test(stdout);
  const hasProgressIndicator = /(\d+%|\.{3,}|={3,}>|#{3,}|\[=+\s*\]|⠋|⠙|⠹|⠸|⠼|⠴|⠦|⠧|⠇|⠏)/.test(stdout);

  let clarity: ExperienceGrade = 'acceptable';
  if (isStructured && hasColor) clarity = 'excellent';
  else if (isStructured || hasColor) clarity = 'good';
  else if (stdout.trim().length > 0) clarity = 'acceptable';
  else clarity = 'poor';

  return { isStructured, hasColor, hasProgressIndicator, outputClarity: clarity };
}

function isJsonOutput(output: string): boolean {
  const trimmed = output.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function isTableOutput(output: string): boolean {
  const lines = output.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;
  // Check if lines have consistent column separators (pipe or tab-aligned)
  const pipeLines = lines.filter((l) => l.includes('|'));
  const tabLines = lines.filter((l) => l.includes('\t'));
  return pipeLines.length >= 2 || tabLines.length >= 2;
}

function generateCliNarrative(result: Omit<CliExperienceResult, 'narrative'>): string {
  const lines: string[] = [];

  lines.push(`The command "${result.command}" was evaluated from a user experience perspective.`);
  lines.push(`Startup took ${result.performance.startupTime}ms and total execution took ${result.performance.totalTime}ms (rated ${result.performance.grade}).`);

  const out = result.outputExperience;
  if (out.isStructured) {
    lines.push('Output is well-structured (JSON or tabular format), making it easy to parse.');
  }
  if (out.hasColor) {
    lines.push('Color coding is used, improving readability.');
  }
  if (out.hasProgressIndicator) {
    lines.push('Progress feedback is provided during execution.');
  }

  if (result.errorExperience.errorsEncountered > 0) {
    lines.push(`${result.errorExperience.errorsEncountered} error(s) were encountered.`);
  }

  lines.push(`Overall CLI experience: ${result.overallExperience}.`);
  return lines.join(' ');
}

export async function experienceLocal(params: ExperienceLocalParams): Promise<CliExperienceResult> {
  const { command, timeout = DEFAULT_TIMEOUT, cwd } = params;

  return new Promise<CliExperienceResult>((resolve) => {
    const startTime = Date.now();
    let firstOutputTime: number | null = null;
    let stdout = '';
    let stderr = '';
    let exitCode: number | null = null;
    let timedOut = false;

    const parts = command.split(/\s+/);
    const cmd = parts[0];
    const args = parts.slice(1);

    const proc = spawn(cmd, args, {
      shell: true,
      cwd,
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGTERM');
    }, timeout);

    proc.stdout.on('data', (chunk: Buffer) => {
      if (firstOutputTime === null) {
        firstOutputTime = Date.now();
      }
      stdout += chunk.toString();
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      if (firstOutputTime === null) {
        firstOutputTime = Date.now();
      }
      stderr += chunk.toString();
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      exitCode = code;
      const totalTime = Date.now() - startTime;
      const startupTime = firstOutputTime !== null ? firstOutputTime - startTime : totalTime;

      // Analyze output
      const outputExperience = analyzeOutput(stdout);

      // Grade performance
      const performance = gradeCliPerformance(
        startupTime,
        totalTime,
        Buffer.byteLength(stdout, 'utf-8'),
        outputExperience.hasProgressIndicator,
      );

      // Analyze errors
      const errors: Array<{ source: string; message: string }> = [];
      if (stderr.trim().length > 0 || exitCode !== 0) {
        const errorEntry = analyzeCliError(stderr, exitCode);
        errors.push({ source: errorEntry.source, message: errorEntry.rawMessage });
      }
      if (timedOut) {
        errors.push({ source: 'timeout', message: `Command timed out after ${timeout}ms` });
      }
      const errorExperience = analyzeErrorExperience(errors);

      const overallExperience = gradeOverallCli(performance.grade, errorExperience.overallErrorExperience, outputExperience.outputClarity);

      const partial = {
        command,
        performance,
        errorExperience,
        outputExperience,
        overallExperience,
      };

      resolve({
        ...partial,
        narrative: generateCliNarrative(partial),
      });
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      const totalTime = Date.now() - startTime;

      const performance = gradeCliPerformance(totalTime, totalTime, 0, false);
      const errorExperience = analyzeErrorExperience([
        { source: 'spawn', message: err.message },
      ]);
      const outputExperience = { isStructured: false, hasColor: false, hasProgressIndicator: false, outputClarity: 'critical' as ExperienceGrade };

      const partial = {
        command,
        performance,
        errorExperience,
        outputExperience,
        overallExperience: 'critical' as ExperienceGrade,
      };

      resolve({
        ...partial,
        narrative: generateCliNarrative(partial),
      });
    });
  });
}
