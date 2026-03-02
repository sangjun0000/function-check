import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock playwright before importing browser-session
vi.mock('playwright', () => {
  const mockPage = { goto: vi.fn(), close: vi.fn() };
  const mockContext = { newPage: vi.fn().mockResolvedValue(mockPage) };
  const mockBrowser = {
    newContext: vi.fn().mockResolvedValue(mockContext),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    chromium: {
      launch: vi.fn().mockResolvedValue(mockBrowser),
    },
  };
});

// We need to test with a fresh module to reset singleton state between tests.
// Import after mock so we can re-import with vi.resetModules.
import { chromium } from 'playwright';

const mockChromium = vi.mocked(chromium);

// Helper: re-import browser-session with fresh module state
async function freshImport() {
  vi.resetModules();
  vi.mock('playwright', () => {
    const mockPage = { goto: vi.fn(), close: vi.fn() };
    const mockContext = { newPage: vi.fn().mockResolvedValue(mockPage) };
    const mockBrowser = {
      newContext: vi.fn().mockResolvedValue(mockContext),
      close: vi.fn().mockResolvedValue(undefined),
    };
    return {
      chromium: {
        launch: vi.fn().mockResolvedValue(mockBrowser),
      },
    };
  });
  return import('./browser-session.js');
}

describe('browser-session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a new session and returns isNew=true', async () => {
    const { getOrCreateSession, destroyAllSessions } = await freshImport();
    try {
      const { isNew } = await getOrCreateSession('test-1', 60000);
      expect(isNew).toBe(true);
    } finally {
      await destroyAllSessions();
    }
  });

  it('reuses existing session and returns isNew=false', async () => {
    const { getOrCreateSession, destroyAllSessions } = await freshImport();
    try {
      await getOrCreateSession('session-reuse', 60000);
      const { isNew } = await getOrCreateSession('session-reuse', 60000);
      expect(isNew).toBe(false);
    } finally {
      await destroyAllSessions();
    }
  });

  it('hasSession returns true for existing session', async () => {
    const { getOrCreateSession, hasSession, destroyAllSessions } = await freshImport();
    try {
      await getOrCreateSession('has-test', 60000);
      expect(hasSession('has-test')).toBe(true);
    } finally {
      await destroyAllSessions();
    }
  });

  it('hasSession returns false for non-existent session', async () => {
    const { hasSession } = await freshImport();
    expect(hasSession('nonexistent')).toBe(false);
  });

  it('destroySession removes the session', async () => {
    const { getOrCreateSession, destroySession, hasSession } = await freshImport();
    await getOrCreateSession('to-destroy', 60000);
    await destroySession('to-destroy');
    expect(hasSession('to-destroy')).toBe(false);
  });

  it('destroySession on non-existent session does not throw', async () => {
    const { destroySession } = await freshImport();
    await expect(destroySession('no-such-session')).resolves.toBeUndefined();
  });

  it('destroyAllSessions removes all sessions', async () => {
    const { getOrCreateSession, destroyAllSessions, hasSession } = await freshImport();
    await getOrCreateSession('s1', 60000);
    await getOrCreateSession('s2', 60000);
    await destroyAllSessions();
    expect(hasSession('s1')).toBe(false);
    expect(hasSession('s2')).toBe(false);
  });

  it('creates separate pages for separate session IDs', async () => {
    const { getOrCreateSession, destroyAllSessions } = await freshImport();
    try {
      const r1 = await getOrCreateSession('id-a', 60000);
      const r2 = await getOrCreateSession('id-b', 60000);
      // They are separate sessions — both new
      expect(r1.isNew).toBe(true);
      expect(r2.isNew).toBe(true);
    } finally {
      await destroyAllSessions();
    }
  });

  it('returns page object from session', async () => {
    const { getOrCreateSession, destroyAllSessions } = await freshImport();
    try {
      const { page } = await getOrCreateSession('page-test', 60000);
      expect(page).toBeDefined();
    } finally {
      await destroyAllSessions();
    }
  });
});
