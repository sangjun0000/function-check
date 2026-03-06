import { chromium } from 'playwright';
import type {
  DiscoverParams, DiscoverResult, DiscoveredForm, DiscoveredElement,
  DiscoveredNavigation, ApiDiscoveryResult, PageMetadata,
  FeatureChecklistItem, DiscoveredPage,
} from '../types.js';

const MAX_CRAWL_DEPTH = 3;
const MAX_PAGES = 20;
const PAGE_TIMEOUT = 15000;

async function waitForSPA(page: import('playwright').Page): Promise<void> {
  try {
    await page.waitForLoadState('networkidle', { timeout: PAGE_TIMEOUT });
  } catch {
    // Fallback: at least wait for domcontentloaded
    try {
      await page.waitForLoadState('domcontentloaded', { timeout: 5000 });
    } catch {
      // proceed with whatever loaded
    }
  }
}

async function discoverPageElements(page: import('playwright').Page): Promise<{
  forms: DiscoveredForm[];
  buttons: DiscoveredElement[];
  links: DiscoveredElement[];
  inputs: DiscoveredElement[];
  navigation: DiscoveredNavigation[];
  interactiveComponents: DiscoveredElement[];
  metadata: PageMetadata;
}> {
  const forms: DiscoveredForm[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('form')).map((form, i) => {
      const fields = Array.from(form.querySelectorAll('input, select, textarea')).map((el) => {
        const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
        const label = document.querySelector(`label[for="${input.id}"]`);
        return {
          type: input.tagName.toLowerCase() === 'input' ? (input as HTMLInputElement).type || 'text' : input.tagName.toLowerCase(),
          name: input.name || input.id || '',
          id: input.id || '',
          placeholder: (input as HTMLInputElement).placeholder || '',
          required: (input as HTMLInputElement).required || false,
          label: label?.textContent?.trim() || '',
        };
      });

      const id = form.id || `form-${i}`;
      const selector = form.id ? `#${form.id}` : `form:nth-of-type(${i + 1})`;
      return {
        selector,
        id,
        action: form.action || '',
        method: (form.method || 'GET').toUpperCase(),
        fields,
      };
    });
  });

  const buttons: DiscoveredElement[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]')).map((el, i) => {
      const text = el.textContent?.trim() || (el as HTMLInputElement).value || el.getAttribute('aria-label') || '';
      const id = el.id || '';
      const selector = id ? `#${id}` : `button:nth-of-type(${i + 1})`;
      return { selector, text, id, type: (el as HTMLButtonElement).type || 'button' };
    });
  });

  const links: DiscoveredElement[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a[href]')).slice(0, 100).map((el) => {
      const anchor = el as HTMLAnchorElement;
      return {
        selector: anchor.id ? `#${anchor.id}` : `a[href="${anchor.getAttribute('href')}"]`,
        text: anchor.textContent?.trim() || '',
        id: anchor.id || '',
        href: anchor.href,
      };
    });
  });

  const inputs: DiscoveredElement[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('input:not([type="hidden"]), select, textarea')).map((el, i) => {
      const input = el as HTMLInputElement;
      const id = input.id || '';
      const selector = id ? `#${id}` : `${input.tagName.toLowerCase()}:nth-of-type(${i + 1})`;
      return {
        selector,
        text: input.name || input.id || input.placeholder || '',
        id,
        type: input.type || el.tagName.toLowerCase(),
      };
    });
  });

  const navigation: DiscoveredNavigation[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('nav')).map((nav, i) => {
      const navLinks = Array.from(nav.querySelectorAll('a[href]')).map((a) => ({
        text: a.textContent?.trim() || '',
        href: (a as HTMLAnchorElement).href,
        selector: a.id ? `#${a.id}` : `a[href="${a.getAttribute('href')}"]`,
      }));
      return {
        selector: nav.id ? `#${nav.id}` : `nav:nth-of-type(${i + 1})`,
        id: nav.id || '',
        links: navLinks,
      };
    });
  });

  const interactiveComponents: DiscoveredElement[] = await page.evaluate(() => {
    const components: { selector: string; text: string; id: string; role?: string }[] = [];

    document.querySelectorAll('[role="dialog"], [role="modal"], .modal, [data-modal]').forEach((el, i) => {
      components.push({
        selector: el.id ? `#${el.id}` : `[role="dialog"]:nth-of-type(${i + 1})`,
        text: el.getAttribute('aria-label') || el.id || 'modal',
        id: el.id || '',
        role: 'modal',
      });
    });

    document.querySelectorAll('[role="listbox"], [role="combobox"], select, .dropdown').forEach((el, i) => {
      components.push({
        selector: el.id ? `#${el.id}` : `[role="listbox"]:nth-of-type(${i + 1})`,
        text: el.getAttribute('aria-label') || el.id || 'dropdown',
        id: el.id || '',
        role: 'dropdown',
      });
    });

    document.querySelectorAll('[role="tab"], [role="tablist"]').forEach((el, i) => {
      components.push({
        selector: el.id ? `#${el.id}` : `[role="tab"]:nth-of-type(${i + 1})`,
        text: el.textContent?.trim() || el.id || 'tab',
        id: el.id || '',
        role: 'tab',
      });
    });

    return components;
  });

  const metadata: PageMetadata = await page.evaluate(() => {
    const headings: { level: number; text: string }[] = [];
    document.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
      headings.push({ level: parseInt(h.tagName[1]), text: h.textContent?.trim() || '' });
    });
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
      headings,
      lang: document.documentElement.lang || '',
    };
  });

  return { forms, buttons, links, inputs, navigation, interactiveComponents, metadata };
}

function isSameOrigin(base: string, target: string): boolean {
  try {
    const baseUrl = new URL(base);
    const targetUrl = new URL(target);
    return baseUrl.origin === targetUrl.origin;
  } catch {
    return false;
  }
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    u.search = '';
    return u.href;
  } catch {
    return url;
  }
}

function generateChecklist(pages: DiscoveredPage[]): FeatureChecklistItem[] {
  const checklist: FeatureChecklistItem[] = [];
  let id = 1;

  for (const page of pages) {
    // Page accessibility check
    checklist.push({
      id: id++,
      feature: `Page Load: ${page.metadata.title || page.url}`,
      page: page.url,
      type: 'page_load',
      selector: undefined,
      status: 'pending',
    });

    // Form features
    for (const form of page.forms) {
      const formName = form.id !== form.selector
        ? form.id
        : (form.fields.length > 0 ? `Form (${form.fields.map((f) => f.name || f.type).join(', ')})` : 'Form');
      checklist.push({
        id: id++,
        feature: `Form Submit: ${formName}`,
        page: page.url,
        type: 'form',
        selector: form.selector,
        status: 'pending',
        details: {
          action: form.action,
          method: form.method,
          fields: form.fields,
        },
      });
    }

    // Button features
    for (const button of page.buttons) {
      if (!button.text && !button.id) continue; // skip anonymous buttons
      checklist.push({
        id: id++,
        feature: `Button: ${button.text || button.id}`,
        page: page.url,
        type: 'button',
        selector: button.selector,
        status: 'pending',
      });
    }

    // Navigation links (internal)
    for (const nav of page.navigation) {
      for (const link of nav.links) {
        if (!link.text) continue;
        checklist.push({
          id: id++,
          feature: `Nav Link: ${link.text}`,
          page: page.url,
          type: 'link',
          selector: link.selector,
          status: 'pending',
          details: { href: link.href },
        });
      }
    }

    // Interactive components
    for (const comp of page.interactiveComponents) {
      checklist.push({
        id: id++,
        feature: `${comp.role || 'Interactive'}: ${comp.text || comp.id}`,
        page: page.url,
        type: 'interactive',
        selector: comp.selector,
        status: 'pending',
      });
    }
  }

  return checklist;
}

async function discoverWeb(url: string, depth: number): Promise<DiscoverResult> {
  const browser = await chromium.launch({ headless: true });

  try {
    const visited = new Set<string>();
    const toVisit: { url: string; depth: number }[] = [{ url: normalizeUrl(url), depth: 0 }];
    const pages: DiscoveredPage[] = [];

    while (toVisit.length > 0 && pages.length < MAX_PAGES) {
      const current = toVisit.shift()!;
      const normalized = normalizeUrl(current.url);

      if (visited.has(normalized)) continue;
      visited.add(normalized);

      let context;
      try {
        context = await browser.newContext();
        const page = await context.newPage();

        const response = await page.goto(current.url, { waitUntil: 'load', timeout: PAGE_TIMEOUT });
        const httpStatus = response?.status() ?? 0;

        await waitForSPA(page);

        const elements = await discoverPageElements(page);

        const discoveredPage: DiscoveredPage = {
          url: current.url,
          httpStatus,
          depth: current.depth,
          ...elements,
        };
        pages.push(discoveredPage);

        // Collect links to crawl (only same-origin, within depth limit)
        if (current.depth < depth) {
          for (const link of elements.links) {
            if (link.href && isSameOrigin(url, link.href)) {
              const normalizedLink = normalizeUrl(link.href);
              if (!visited.has(normalizedLink)) {
                toVisit.push({ url: link.href, depth: current.depth + 1 });
              }
            }
          }

          // Also follow navigation links
          for (const nav of elements.navigation) {
            for (const link of nav.links) {
              if (link.href && isSameOrigin(url, link.href)) {
                const normalizedLink = normalizeUrl(link.href);
                if (!visited.has(normalizedLink)) {
                  toVisit.push({ url: link.href, depth: current.depth + 1 });
                }
              }
            }
          }
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        pages.push({
          url: current.url,
          httpStatus: 0,
          depth: current.depth,
          forms: [],
          buttons: [],
          links: [],
          inputs: [],
          navigation: [],
          interactiveComponents: [],
          metadata: { title: '', description: '', headings: [], lang: '' },
          error: message,
        });
      } finally {
        if (context) await context.close();
      }
    }

    // Generate feature checklist from all discovered pages
    const checklist = generateChecklist(pages);

    // Build combined result (first page is primary)
    const primary = pages[0] || {
      forms: [], buttons: [], links: [], inputs: [],
      navigation: [], interactiveComponents: [],
      metadata: { title: '', description: '', headings: [], lang: '' },
    };

    return {
      type: 'web',
      url,
      forms: primary.forms,
      buttons: primary.buttons,
      links: primary.links,
      inputs: primary.inputs,
      navigation: primary.navigation,
      interactiveComponents: primary.interactiveComponents,
      metadata: primary.metadata,
      pages,
      checklist,
      totalPages: pages.length,
      totalFeatures: checklist.length,
    };
  } finally {
    await browser.close();
  }
}

async function discoverApi(url: string): Promise<DiscoverResult> {
  const endpoints: ApiDiscoveryResult[] = [];

  try {
    const optionsRes = await fetch(url, { method: 'OPTIONS' });
    const allowHeader = optionsRes.headers.get('allow') || optionsRes.headers.get('access-control-allow-methods') || '';
    endpoints.push({
      path: url,
      methods: allowHeader ? allowHeader.split(',').map((m) => m.trim()) : ['GET'],
      status: optionsRes.status,
      description: 'Base endpoint (OPTIONS discovery)',
    });
  } catch {
    // Ignore fetch errors
  }

  const specPaths = ['/api', '/graphql', '/swagger.json', '/openapi.json', '/api/swagger.json', '/api/openapi.json', '/v1', '/api/v1'];
  const baseUrl = new URL(url);

  for (const path of specPaths) {
    try {
      const probeUrl = `${baseUrl.protocol}//${baseUrl.host}${path}`;
      const res = await fetch(probeUrl, { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        let schema: unknown;
        try {
          schema = await res.json();
        } catch {
          // Not JSON
        }
        endpoints.push({
          path: probeUrl,
          methods: ['GET'],
          status: res.status,
          description: `Discovered at ${path}`,
          schema,
        });
      }
    } catch {
      // Path not found or error — skip
    }
  }

  // Generate checklist for API endpoints
  const checklist: FeatureChecklistItem[] = endpoints.map((ep, i) => ({
    id: i + 1,
    feature: `API: ${ep.methods.join('/')} ${ep.path}`,
    page: ep.path,
    type: 'api_endpoint' as const,
    selector: undefined,
    status: 'pending' as const,
    details: { methods: ep.methods, status: ep.status },
  }));

  return {
    type: 'api',
    url,
    endpoints,
    forms: [],
    buttons: [],
    links: [],
    inputs: [],
    navigation: [],
    interactiveComponents: [],
    metadata: { title: '', description: '', headings: [], lang: '' },
    checklist,
    totalFeatures: checklist.length,
  };
}

export async function discover(params: DiscoverParams): Promise<DiscoverResult> {
  const { url, type, depth = MAX_CRAWL_DEPTH } = params;

  if (type === 'api') {
    return discoverApi(url);
  }

  if (type === 'web') {
    return discoverWeb(url, depth);
  }

  // Auto-detect
  const isLikelyApi = url.includes('/api') || url.includes('/graphql') || url.includes('/swagger') || url.includes('/openapi');
  return isLikelyApi ? discoverApi(url) : discoverWeb(url, depth);
}
