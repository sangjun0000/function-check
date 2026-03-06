import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock playwright before importing discover
vi.mock('playwright', () => {
  const createMockPage = () => ({
    goto: vi.fn().mockResolvedValue({ status: () => 200 }),
    evaluate: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
  });
  const createMockContext = (page: ReturnType<typeof createMockPage>) => ({
    newPage: vi.fn().mockResolvedValue(page),
    close: vi.fn().mockResolvedValue(undefined),
  });
  const mockPage = createMockPage();
  const mockContext = createMockContext(mockPage);
  const mockBrowser = {
    newContext: vi.fn().mockResolvedValue(mockContext),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    chromium: {
      launch: vi.fn().mockResolvedValue(mockBrowser),
    },
    _mockPage: mockPage,
    _mockContext: mockContext,
    _mockBrowser: mockBrowser,
    _createMockPage: createMockPage,
    _createMockContext: createMockContext,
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
    goto: vi.fn().mockResolvedValue({ status: () => 200 }),
    evaluate: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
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

// Reset and setup browser -> context -> page chain
function setupBrowserWithPage(page: ReturnType<typeof setupWebPageEvaluates>) {
  vi.clearAllMocks();
  const mockContext = {
    newPage: vi.fn().mockResolvedValue(page),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const mockBrowser = {
    newContext: vi.fn().mockResolvedValue(mockContext),
    close: vi.fn().mockResolvedValue(undefined),
  };
  mockChromiumLaunch.mockResolvedValue(mockBrowser as never);
  return { mockContext, mockBrowser };
}

describe('discover - web page discovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('returns type=web and the requested URL', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.type).toBe('web');
    expect(result.url).toBe('http://example.com');
  });

  it('returns discovered forms with fields', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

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

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.buttons).toHaveLength(1);
    expect(result.buttons[0].text).toBe('Submit');
    expect(result.buttons[0].type).toBe('submit');
  });

  it('returns discovered links', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.links).toHaveLength(2);
    expect(result.links[0].text).toBe('Home');
    expect(result.links[1].href).toBe('http://example.com/about');
  });

  it('returns discovered inputs', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.inputs).toHaveLength(1);
    expect(result.inputs[0].id).toBe('username');
    expect(result.inputs[0].type).toBe('text');
  });

  it('returns discovered navigation with links', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.navigation).toHaveLength(1);
    expect(result.navigation[0].links).toHaveLength(1);
    expect(result.navigation[0].links[0].text).toBe('Home');
  });

  it('returns discovered interactive components', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.interactiveComponents).toHaveLength(1);
    expect(result.interactiveComponents[0].role).toBe('modal');
    expect(result.interactiveComponents[0].id).toBe('modal');
  });

  it('returns page metadata', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.metadata.title).toBe('Test Page');
    expect(result.metadata.description).toBe('A test page');
    expect(result.metadata.headings).toHaveLength(1);
    expect(result.metadata.lang).toBe('en');
  });

  it('generates a feature checklist', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.checklist).toBeDefined();
    expect(result.checklist!.length).toBeGreaterThan(0);

    // Should have page_load, form, button entries
    const types = result.checklist!.map((c) => c.type);
    expect(types).toContain('page_load');
    expect(types).toContain('form');
    expect(types).toContain('button');
  });

  it('all checklist items start as pending', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    for (const item of result.checklist!) {
      expect(item.status).toBe('pending');
    }
  });

  it('returns totalPages and totalFeatures', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.totalPages).toBe(1);
    expect(result.totalFeatures).toBeGreaterThan(0);
  });

  it('returns pages array with discovered pages', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });

    expect(result.pages).toBeDefined();
    expect(result.pages).toHaveLength(1);
    expect(result.pages![0].url).toBe('http://example.com/');
    expect(result.pages![0].httpStatus).toBe(200);
  });

  it('closes the browser even on error', async () => {
    vi.clearAllMocks();
    const mockContext = {
      newPage: vi.fn().mockRejectedValue(new Error('context error')),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const mockBrowser = {
      newContext: vi.fn().mockResolvedValue(mockContext),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    // Should not throw — errors are captured per page
    const result = await discover({ url: 'http://example.com', type: 'web', depth: 0 });
    expect(result.pages![0].error).toBeDefined();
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

    const result = await discover({ url: 'http://empty.com', type: 'web', depth: 0 });

    expect(result.forms).toHaveLength(0);
    expect(result.buttons).toHaveLength(0);
    expect(result.links).toHaveLength(0);
  });
});

describe('discover - API discovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it('returns type=api and the requested URL', async () => {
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
  });

  it('generates checklist for API endpoints', async () => {
    mockFetch.mockImplementation((url: string, opts: { method: string }) => {
      if (opts?.method === 'OPTIONS') {
        return Promise.resolve({
          status: 200,
          headers: {
            get: (name: string) => name === 'allow' ? 'GET' : null,
          },
          ok: false,
        });
      }
      return Promise.reject(new Error('not found'));
    });

    const result = await discover({ url: 'http://api.example.com', type: 'api' });

    expect(result.checklist).toBeDefined();
    expect(result.checklist!.length).toBeGreaterThan(0);
    expect(result.checklist![0].type).toBe('api_endpoint');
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
    expect(mockChromiumLaunch).not.toHaveBeenCalled();
  });

  it('auto-detects API type when URL contains /graphql', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await discover({ url: 'http://example.com/graphql' });

    expect(result.type).toBe('api');
    expect(mockChromiumLaunch).not.toHaveBeenCalled();
  });

  it('auto-detects web type for a plain URL', async () => {
    const page = setupWebPageEvaluates();
    setupBrowserWithPage(page);

    const result = await discover({ url: 'http://example.com/home', depth: 0 });

    expect(result.type).toBe('web');
    expect(mockChromiumLaunch).toHaveBeenCalled();
  });

  it('explicit type=api overrides URL pattern', async () => {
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

  it('captures page.goto failure as page error instead of throwing', async () => {
    vi.clearAllMocks();
    const mockContext = {
      newPage: vi.fn().mockResolvedValue({
        goto: vi.fn().mockRejectedValue(new Error('net::ERR_NAME_NOT_RESOLVED')),
        waitForLoadState: vi.fn().mockResolvedValue(undefined),
        evaluate: vi.fn(),
        close: vi.fn(),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const mockBrowser = {
      newContext: vi.fn().mockResolvedValue(mockContext),
      close: vi.fn().mockResolvedValue(undefined),
    };
    mockChromiumLaunch.mockResolvedValue(mockBrowser as never);

    const result = await discover({ url: 'http://invalid-url-xyz.com', type: 'web', depth: 0 });

    expect(result.pages).toBeDefined();
    expect(result.pages![0].error).toContain('net::ERR_NAME_NOT_RESOLVED');
    expect(mockBrowser.close).toHaveBeenCalled();
  });
});
