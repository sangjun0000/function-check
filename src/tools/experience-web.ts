import { runActionsWithExperienceAnalysis } from '../utils/experience-runner.js';
import type { WebAction, WebExperienceResult } from '../types.js';

export interface ExperienceWebParams {
  url: string;
  actions: WebAction[];
  session_id?: string;
  check_accessibility?: boolean;
  check_performance?: boolean;
  viewport?: { width: number; height: number };
  expected_load_time?: number;
}

export async function experienceWeb(params: ExperienceWebParams): Promise<WebExperienceResult> {
  const { url, actions, session_id, check_accessibility, check_performance, viewport, expected_load_time } = params;

  return runActionsWithExperienceAnalysis(url, actions, {
    session_id,
    check_accessibility: check_accessibility ?? true,
    check_performance: check_performance ?? true,
    viewport,
    expected_load_time,
  });
}
