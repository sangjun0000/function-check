import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { defaultConfig } from './config.js';

interface Session {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  idleTimer: ReturnType<typeof setTimeout>;
}

const sessions = new Map<string, Session>();
// Pending creation promises — prevents duplicate browsers for the same ID
const pendingCreations = new Map<string, Promise<{ page: Page; isNew: boolean }>>();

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
  idleTimeoutMs = defaultConfig.sessionIdleTimeoutMs,
  headless = true
): Promise<{ page: Page; isNew: boolean }> {
  const existing = sessions.get(id);
  if (existing) {
    resetIdleTimer(id, idleTimeoutMs);
    return { page: existing.page, isNew: false };
  }

  // If a creation for this id is already in-flight, wait for it
  const pending = pendingCreations.get(id);
  if (pending) {
    return pending;
  }

  // Enforce browser pool limit
  if (sessions.size >= defaultConfig.maxBrowserInstances) {
    throw new Error(
      `Browser pool limit reached (${defaultConfig.maxBrowserInstances}). ` +
      `Close an existing session before opening a new one.`
    );
  }

  const creationPromise = (async (): Promise<{ page: Page; isNew: boolean }> => {
    const browser = await chromium.launch({ headless });
    const context = await browser.newContext();
    const page = await context.newPage();

    const idleTimer = setTimeout(() => closeSession(id), idleTimeoutMs);

    sessions.set(id, { browser, context, page, idleTimer });
    return { page, isNew: true };
  })();

  pendingCreations.set(id, creationPromise);

  try {
    return await creationPromise;
  } finally {
    pendingCreations.delete(id);
  }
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
