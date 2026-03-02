import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock playwright before importing discover
vi.mock('playwright', () => {
  const mockPage = {
    goto: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const mockBrowser = {
    newPage: vi.fn().mockResolvedValue(mockPage),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    chromium: {
      launch: vi.fn().mockResolvedValue(mockBrowser),
    },
  };
});

// Mock global fetch for API discovery
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import { chromium } from 'playwright';
import { discover } from './discover.js';

const mockChromiumLaunch = vi.mocked(chromium.launch);

// Build a full evaluate sequence for a typical web page
function setupWebPageEvaluates(overrides: {
  forms?: unknown[];
  buttons?: unknown[];
  links?: unknown[];
  inputs?: unknown[];
  navigation?: unknown[];
  interactiveComponents?: unknown[];
  metadata?: unknown;
} = {}) {
  const page = {
    goto: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };

  const defaultForms = [
    {
      selector: '#login-form',
      id: 'login-form',
      action: '/login',
      method: 'POST',
      fields: [
        { type: 'text', name: 'username', id: 'username', placeholder: 'Enter username', required: true, label: 'Username' },
        { type: 'password', name: 'password', id: 'password', placeholder: '', required: true, label: 'Password' },
      ],
    },
  ];
  const defaultButtons = [
    { selector: '#submit-btn', text: 'Submit', id: 'submit-btn', type: 'submit' },
  ];
  const defaultLinks = [
    { selector: 'a[href="/home"]', text: 'Home', id: '', href: 'http://example.com/home' },
    { selector: 'a[href="/about"]', text: 'About', id: '', href: 'http://example.com/about' },
  ];
  const defaultInputs = [
    { selector: '#username', text: 'username', id: 'username', type: 'text' },
  ];
  const defaultNavigation = [
    {
      selector: 'nav:nth-of-type(1)',
      id: '',
      links: [{ text: 'Home', href: '/home', selector: 'a[href="/home"]' }],
    },
  ];
  const defaultInteractiveComponents = [
    { selector: '#modal', text: 'dialog', id: 'modal', role: 'modal' },
  ];
  const defaultMetadata = {
    title: 'Test Page',
    description: 'A test page',
    headings: [{ level: 1, text: 'Welcome' }],
    lang: 'en',
  };

  page.evaluate
    .mockResolvedValueOnce(overrides.forms ?? defaultForms)
    .mockResolvedValueOnce(overrides.buttons ?? defaultButtons)
    .mockResolvedValueOnce(overrides.links ?? defaultLinks)
    .mockResolvedValueOnce(overrides.inputs ?? defaultInputs)
    .mockResolvedValueOnce(overrides.navigation ?? defaultNavigation)
    .mockResolvedValueOnce(overrides.interactiveComponents ?? defaultInteractiveComponents)
    .mockResolvedValueOnce(overrides.metadata ?? defaultMetadata);

  return page;
}

// Reset all mocks and re-wire the playwright chain with a fresh page
function setupBrowserWithPage(page: ReturnType<typeof setupWebPageEvaluates>) {
  vi.clearAllMocks();
  const mockBrowser = {
    newPage: vi.fn().mockResolvedValue(page),
    close: vi.fn().mockResolvedValue(undefined),
  };
  mockChromiumLaunch.mockResolvedValue(mockBrowser as never);
}

describe('discover - web page discovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('returns type=web and the requested URL', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.type).toBe('web');
    expect(result.url).toBe('http://example.com');
  });

  it('returns discovered forms with fields', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.forms).toHaveLength(1);
    expect(result.forms[0].id).toBe('login-form');
    expect(result.forms[0].method).toBe('POST');
    expect(result.forms[0].fields).toHaveLength(2);
    expect(result.forms[0].fields[0].name).toBe('username');
    expect(result.forms[0].fields[0].required).toBe(true);
  });

  it('returns discovered buttons', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.buttons).toHaveLength(1);
    expect(result.buttons[0].text).toBe('Submit');
    expect(result.buttons[0].type).toBe('submit');
  });

  it('returns discovered links (up to 50)', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.links).toHaveLength(2);
    expect(result.links[0].text).toBe('Home');
    expect(result.links[1].href).toBe('http://example.com/about');
  });

  it('returns discovered inputs', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.inputs).toHaveLength(1);
    expect(result.inputs[0].id).toBe('username');
    expect(result.inputs[0].type).toBe('text');
  });

  it('returns discovered navigation with links', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.navigation).toHaveLength(1);
    expect(result.navigation[0].links).toHaveLength(1);
    expect(result.navigation[0].links[0].text).toBe('Home');
  });

  it('returns discovered interactive components (modals, dropdowns, tabs)', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.interactiveComponents).toHaveLength(1);
    expect(result.interactiveComponents[0].role).toBe('modal');
    expect(result.interactiveComponents[0].id).toBe('modal');
  });

  it('returns page metadata (title, description, headings, lang)', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web' });

    expect(result.metadata.title).toBe('Test Page');
    expect(result.metadata.description).toBe('A test page');
    expect(result.metadata.headings).toHaveLength(1);
    expect(result.metadata.headings[0]).toEqual({ level: 1, text: 'Welcome' });
    expect(result.metadata.lang).toBe('en');
  });

  it('navigates to the URL using goto', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    await discover({ url: 'http://example.com/app', type: 'web' });

    expect(page.goto).toHaveBeenCalledWith('http://example.com/app', { waitUntil: 'load' });
  });

  it('closes the browser even if page.evaluate throws', async () => {
    vi.clearAllMocks();
    const page = {
      goto: vi.fn().mockResolvedValue(undefined),
      evaluate: vi.fn().mockRejectedValue(new Error('evaluate crashed')),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const mockBrowser = {
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    await expect(discover({ url: 'http://example.com', type: 'web' })).rejects.toThrow('evaluate crashed');
    expect(mockBrowser.close).toHaveBeenCalled();
  });

  it('returns empty arrays for a page with no interactive elements', async () => {
    const page = setupWebPageEvaluates({
      forms: [],
      buttons: [],
      links: [],
      inputs: [],
      navigation: [],
      interactiveComponents: [],
      metadata: { title: 'Empty Page', description: '', headings: [], lang: '' },
    });
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://empty.com', type: 'web' });

    expect(result.forms).toHaveLength(0);
    expect(result.buttons).toHaveLength(0);
    expect(result.links).toHaveLength(0);
    expect(result.inputs).toHaveLength(0);
    expect(result.navigation).toHaveLength(0);
    expect(result.interactiveComponents).toHaveLength(0);
  });
});

describe('discover - API discovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('returns type=api and the requested URL', async () => {
    // All fetch calls fail (no endpoints found)
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.type).toBe('api');
    expect(result.url).toBe('http://api.example.com');
  });

  it('discovers endpoint from OPTIONS response with Allow header', async () => {
    mockFetch.mockImplementation((url: string, opts: { method: string }) => {
      if (opts?.method === 'OPTIONS') {
        return Promise.resolve({
          status: 200,
          headers: {
            get: (name: string) => name === 'allow' ? 'GET, POST, DELETE' : null,
          },
          ok: false,
        });
      }
      return Promise.reject(new Error('not found'));
    });

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.endpoints).toBeDefined();
    expect(result.endpoints!.length).toBeGreaterThanOrEqual(1);
    expect(result.endpoints![0].methods).toContain('GET');
    expect(result.endpoints![0].methods).toContain('POST');
    expect(result.endpoints![0].description).toContain('OPTIONS');
  });

  it('discovers endpoint from access-control-allow-methods header', async () => {
    mockFetch.mockImplementation((url: string, opts: { method: string }) => {
      if (opts?.method === 'OPTIONS') {
        return Promise.resolve({
          status: 204,
          headers: {
            get: (name: string) =>
              name === 'access-control-allow-methods' ? 'GET, PUT' : null,
          },
          ok: false,
        });
      }
      return Promise.reject(new Error('not found'));
    });

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.endpoints![0].methods).toContain('GET');
    expect(result.endpoints![0].methods).toContain('PUT');
  });

  it('probes swagger.json and includes it as discovered endpoint', async () => {
    mockFetch.mockImplementation((url: string, opts: { method: string }) => {
      if (opts?.method === 'OPTIONS') {
        return Promise.reject(new Error('no OPTIONS'));
      }
      if (url.includes('/swagger.json')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () => Promise.resolve({ openapi: '3.0.0', info: { title: 'My API' } }),
        });
      }
      return Promise.reject(new Error('not found'));
    });

    const result = await discover({ url: 'http://api.example.com/api', type: 'api' });

    const swaggerEndpoint = result.endpoints?.find((e) => e.path.includes('/swagger.json'));
    expect(swaggerEndpoint).toBeDefined();
    expect(swaggerEndpoint?.status).toBe(200);
    expect(swaggerEndpoint?.schema).toEqual({ openapi: '3.0.0', info: { title: 'My API' } });
  });

  it('probes openapi.json and includes it as discovered endpoint', async () => {
    mockFetch.mockImplementation((url: string, opts: { method: string }) => {
      if (opts?.method === 'OPTIONS') {
        return Promise.reject(new Error('no OPTIONS'));
      }
      if (url.includes('/openapi.json')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: () => Promise.resolve({ openapi: '3.1.0' }),
        });
      }
      return Promise.reject(new Error('not found'));
    });

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    const openApiEndpoint = result.endpoints?.find((e) => e.path.includes('/openapi.json'));
    expect(openApiEndpoint).toBeDefined();
    expect(openApiEndpoint?.schema).toBeDefined();
  });

  it('returns empty endpoints when all probes fail', async () => {
    mockFetch.mockRejectedValue(new Error('ECONNREFUSED'));

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.endpoints).toHaveLength(0);
  });

  it('returns empty web collections for API discovery', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.forms).toHaveLength(0);
    expect(result.buttons).toHaveLength(0);
    expect(result.links).toHaveLength(0);
    expect(result.inputs).toHaveLength(0);
    expect(result.navigation).toHaveLength(0);
    expect(result.interactiveComponents).toHaveLength(0);
  });

  it('uses GET with Accept: application/json for spec probing', async () => {
    const calls: Array<[string, unknown]> = [];
    mockFetch.mockImplementation((url: string, opts: unknown) => {
      calls.push([url, opts]);
      return Promise.reject(new Error('not found'));
    });

    await discover({ url: 'http://api.example.com', type: 'api' });

    const getCall = calls.find(([, opts]) =>
      (opts as { method?: string; headers?: Record<string, string> })?.method === 'GET'
    );
    expect(getCall).toBeDefined();
    const opts = getCall![1] as { headers: Record<string, string> };
    expect(opts.headers?.Accept).toBe('application/json');
  });
});

describe('discover - auto-detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('auto-detects API type when URL contains /api', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/api/users' });

    expect(result.type).toBe('api');
    // Browser should NOT have been launched for API URLs
    expect(mockChromiumLaunch).not.toHaveBeenCalled();
  });

  it('auto-detects API type when URL contains /graphql', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/graphql' });

    expect(result.type).toBe('api');
    expect(mockChromiumLaunch).not.toHaveBeenCalled();
  });

  it('auto-detects API type when URL contains /swagger', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/swagger/index.html' });

    expect(result.type).toBe('api');
  });

  it('auto-detects API type when URL contains /openapi', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/openapi.json' });

    expect(result.type).toBe('api');
  });

  it('auto-detects web type for a plain URL (no API indicators)', async () => {
    const page = setupWebPageEvaluates();
    const mockBrowser = {
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    const result = await discover({ url: 'http://example.com/home' });

    expect(result.type).toBe('web');
    expect(mockChromiumLaunch).toHaveBeenCalled();
  });

  it('explicit type=web overrides URL pattern (even if URL contains /api)', async () => {
    const page = setupWebPageEvaluates();
    const mockBrowser = {
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    const result = await discover({ url: 'http://example.com/api/docs', type: 'web' });

    expect(result.type).toBe('web');
    expect(mockChromiumLaunch).toHaveBeenCalled();
  });

  it('explicit type=api overrides URL pattern (plain URL)', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/home', type: 'api' });

    expect(result.type).toBe('api');
    expect(mockChromiumLaunch).not.toHaveBeenCalled();
  });
});

describe('discover - error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('propagates browser launch failure', async () => {
    mockChromiumLaunch.mockRejectedValue(new Error('browser crash') as never);

    await expect(discover({ url: 'http://example.com', type: 'web' })).rejects.toThrow('browser crash');
  });

  it('propagates page.goto failure', async () => {
    vi.clearAllMocks();
    const page = {
      goto: vi.fn().mockRejectedValue(new Error('net::ERR_NAME_NOT_RESOLVED')),
      evaluate: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const mockBrowser = {
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    await expect(discover({ url: 'http://invalid-url-xyz.com', type: 'web' })).rejects.toThrow(
      'net::ERR_NAME_NOT_RESOLVED'
    );
    expect(mockBrowser.close).toHaveBeenCalled();
  });
});
