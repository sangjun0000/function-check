import { chromium, Browser, BrowserContext, Page } from 'playwright';

const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

interface Session {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  idleTimer: ReturnType<typeof setTimeout>;
}

const sessions = new Map<string, Session>();

async function closeSession(id: string): Promise<void> {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  clearTimeout(session.idleTimer);
  try {
    await session.browser.close();
  } catch {
    // Ignore errors on close
  }
}

function resetIdleTimer(id: string, idleTimeoutMs: number): void {
  const session = sessions.get(id);
  if (!session) return;
  clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => closeSession(id), idleTimeoutMs);
}

export async function getOrCreateSession(
  id: string,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
  headless = true
): Promise<{ page: Page; isNew: boolean }> {
  const existing = sessions.get(id);
  if (existing) {
    resetIdleTimer(id, idleTimeoutMs);
    return { page: existing.page, isNew: false };
  }

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext();
  const page = await context.newPage();

  const idleTimer = setTimeout(() => closeSession(id), idleTimeoutMs);

  sessions.set(id, { browser, context, page, idleTimer });
  return { page, isNew: true };
}

export async function destroySession(id: string): Promise<void> {
  await closeSession(id);
}

export function hasSession(id: string): boolean {
  return sessions.has(id);
}

export async function destroyAllSessions(): Promise<void> {
  const ids = Array.from(sessions.keys());
  await Promise.all(ids.map(closeSession));
}
