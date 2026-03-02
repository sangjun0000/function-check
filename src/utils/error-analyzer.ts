import type {
  ErrorExperienceEntry,
  ErrorExperienceAnalysis,
  ExperienceGrade,
} from '../types.js';

// ── Jargon detection ──────────────────────────────────────────────────────────

const JARGON_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'stack trace',   pattern: /at \w[\w$.]*\s.*:\d+/m },
  { name: 'DB error',      pattern: /ECONNREFUSED|SQLITE|pg_/i },
  { name: 'type error',    pattern: /TypeError|ReferenceError|undefined is not/i },
  { name: 'UUID',          pattern: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i },
  { name: 'hex code',      pattern: /0x[0-9a-f]+/i },
];

function detectJargon(message: string): string[] {
  return JARGON_PATTERNS
    .filter(({ pattern }) => pattern.test(message))
    .map(({ name }) => name);
}

// ── User-friendliness check ───────────────────────────────────────────────────

const ACTION_WORDS = /\b(try|please|check|ensure|verify|contact)\b/i;
const SECOND_PERSON = /\b(you|your)\b/i;
const STACK_TRACE   = /at \w[\w$.]*\s.*:\d+/m;

function isUserFriendly(message: string): boolean {
  const length = message.length;
  return (
    length > 10 &&
    length < 200 &&
    ACTION_WORDS.test(message) &&
    SECOND_PERSON.test(message) &&
    !STACK_TRACE.test(message)
  );
}

// ── Recovery guidance check ───────────────────────────────────────────────────

const RECOVERY_WORDS = /\b(try|please|check|make sure|contact support)\b/i;
const URL_PATTERN    = /https?:\/\/\S+/;

function hasRecoveryGuidance(message: string): boolean {
  return RECOVERY_WORDS.test(message) || URL_PATTERN.test(message);
}

// ── Grade assignment ──────────────────────────────────────────────────────────

function gradeError(
  message: string,
  friendly: boolean,
  recovery: boolean,
  jargon: string[],
): ExperienceGrade {
  const hasStackTrace = STACK_TRACE.test(message);

  // Raw stack trace or completely unintelligible (very short + jargon only)
  if (hasStackTrace || (jargon.length > 0 && message.length <= 20)) {
    return 'critical';
  }

  // Heavy jargon with no friendly signals
  if (jargon.length >= 2 && !friendly) {
    return 'poor';
  }

  // Meets all quality bars
  if (friendly && recovery && jargon.length === 0) {
    return 'excellent';
  }

  // Friendly and has some guidance
  if (friendly && (recovery || jargon.length === 0)) {
    return 'good';
  }

  // Partially friendly (some jargon or missing guidance)
  if (friendly || (jargon.length <= 1 && message.length > 10)) {
    return 'acceptable';
  }

  return 'poor';
}

function buildSuggestion(
  grade: ExperienceGrade,
  friendly: boolean,
  recovery: boolean,
  jargon: string[],
): string {
  if (grade === 'critical') {
    return 'Replace raw error output with a plain-language message that explains what went wrong.';
  }
  if (grade === 'poor') {
    const terms = jargon.join(', ');
    return `Remove technical jargon (${terms || 'detected terms'}) and rewrite in plain language.`;
  }
  if (!recovery) {
    return 'Add recovery guidance: tell the user what to do next (e.g., retry, check settings, contact support).';
  }
  if (!friendly) {
    return 'Shorten the message, address the user directly ("you/your"), and include an action word.';
  }
  return 'Error message meets quality standards.';
}

// ── Grading order for worst-grade aggregation ─────────────────────────────────

const GRADE_ORDER: ExperienceGrade[] = [
  'excellent',
  'good',
  'acceptable',
  'poor',
  'critical',
];

function worstGrade(grades: ExperienceGrade[]): ExperienceGrade {
  if (grades.length === 0) return 'excellent';
  return grades.reduce((worst, current) => {
    return GRADE_ORDER.indexOf(current) > GRADE_ORDER.indexOf(worst) ? current : worst;
  }, 'excellent' as ExperienceGrade);
}

// ── Public API ────────────────────────────────────────────────────────────────

export function analyzeErrorExperience(
  errors: Array<{ source: string; message: string }>,
): ErrorExperienceAnalysis {
  const entries: ErrorExperienceEntry[] = errors.map(({ source, message }) => {
    const jargonTerms        = detectJargon(message);
    const containsJargon     = jargonTerms.length > 0;
    const userFriendly       = isUserFriendly(message);
    const recoveryGuidance   = hasRecoveryGuidance(message);
    const grade              = gradeError(message, userFriendly, recoveryGuidance, jargonTerms);
    const suggestion         = buildSuggestion(grade, userFriendly, recoveryGuidance, jargonTerms);

    return {
      source,
      rawMessage:           message,
      isUserFriendly:       userFriendly,
      hasRecoveryGuidance:  recoveryGuidance,
      containsJargon,
      jargonTerms,
      grade,
      suggestion,
    };
  });

  return {
    errorsEncountered:      entries.length,
    entries,
    overallErrorExperience: worstGrade(entries.map((e) => e.grade)),
  };
}

export function analyzeHttpErrorResponse(
  status: number,
  body: string,
  _headers: Record<string, string>,
): ErrorExperienceEntry {
  let message = body.trim();

  // Try to extract a human-readable message from a structured JSON body
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (typeof parsed['error'] === 'string') {
      message = parsed['error'];
    } else if (typeof parsed['message'] === 'string') {
      message = parsed['message'];
    }
  } catch {
    // Not JSON — use raw body as-is
  }

  const source           = `HTTP ${status}`;
  const jargonTerms      = detectJargon(message);
  const containsJargon   = jargonTerms.length > 0;
  const userFriendly     = isUserFriendly(message);
  const recoveryGuidance = hasRecoveryGuidance(message);
  const grade            = gradeError(message, userFriendly, recoveryGuidance, jargonTerms);
  const suggestion       = buildSuggestion(grade, userFriendly, recoveryGuidance, jargonTerms);

  return {
    source,
    rawMessage:          message,
    isUserFriendly:      userFriendly,
    hasRecoveryGuidance: recoveryGuidance,
    containsJargon,
    jargonTerms,
    grade,
    suggestion,
  };
}

export function analyzeCliError(
  stderr: string,
  exitCode: number | null,
): ErrorExperienceEntry {
  const message          = stderr.trim();
  const source           = `CLI exit ${exitCode}`;
  const jargonTerms      = detectJargon(message);
  const containsJargon   = jargonTerms.length > 0;
  const userFriendly     = isUserFriendly(message);
  const recoveryGuidance = hasRecoveryGuidance(message);
  const grade            = gradeError(message, userFriendly, recoveryGuidance, jargonTerms);
  const suggestion       = buildSuggestion(grade, userFriendly, recoveryGuidance, jargonTerms);

  return {
    source,
    rawMessage:          message,
    isUserFriendly:      userFriendly,
    hasRecoveryGuidance: recoveryGuidance,
    containsJargon,
    jargonTerms,
    grade,
    suggestion,
  };
}
