import { execSync } from 'node:child_process';
import { platform, release, arch } from 'node:os';
import { cwd } from 'node:process';
import type { EnvironmentContext } from '../types.js';

const SAFE_ENV_VARS = [
  'NODE_ENV', 'TZ', 'LANG', 'LC_ALL', 'RUNNER_OS',
  // GitHub Actions
  'GITHUB_ACTIONS', 'GITHUB_WORKSPACE', 'GITHUB_REF', 'GITHUB_SHA',
  'GITHUB_RUN_ID', 'GITHUB_REPOSITORY',
  // Generic CI
  'CI',
  // GitLab CI
  'GITLAB_CI',
  // Jenkins
  'JENKINS_URL', 'JENKINS_BUILD_NUMBER',
  // Vercel
  'VERCEL', 'VERCEL_ENV',
  // Netlify
  'NETLIFY',
  // Railway
  'RAILWAY_ENVIRONMENT',
];

function getGitContext(): { branch: string; commit: string } | undefined {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    return { branch, commit };
  } catch {
    return undefined;
  }
}

function getNpmVersion(): string {
  try {
    return execSync('npm --version', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return 'unknown';
  }
}

function getOsVersion(): string {
  try {
    if (process.platform === 'win32') {
      return execSync('cmd /c ver', { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    }
    return release();
  } catch {
    return release();
  }
}

export function collectEnvironmentContext(): EnvironmentContext {
  const safeEnv: Record<string, string> = {};
  for (const key of SAFE_ENV_VARS) {
    const value = process.env[key];
    if (value !== undefined) {
      safeEnv[key] = value;
    }
  }

  return {
    os: {
      type: platform(),
      version: getOsVersion(),
      arch: arch(),
    },
    nodeVersion: process.version,
    npmVersion: getNpmVersion(),
    git: getGitContext(),
    workingDirectory: cwd(),
    timestamp: new Date().toISOString(),
    env: safeEnv,
  };
}
