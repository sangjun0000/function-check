import { chromium } from 'playwright';
import type { DiscoverParams, DiscoverResult, DiscoveredForm, DiscoveredElement, DiscoveredNavigation, ApiDiscoveryResult } from '../types.js';

async function discoverWeb(url: string): Promise<DiscoverResult> {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.goto(url, { waitUntil: 'load' });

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
      return Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"]')).map((el, i) => {
        const text = el.textContent?.trim() || (el as HTMLInputElement).value || '';
        const id = el.id || '';
        const selector = id ? `#${id}` : `button:nth-of-type(${i + 1})`;
        return { selector, text, id, type: (el as HTMLButtonElement).type || 'button' };
      });
    });

    const links: DiscoveredElement[] = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('a[href]')).slice(0, 50).map((el) => {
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

      // Modals (common patterns)
      document.querySelectorAll('[role="dialog"], [role="modal"], .modal, [data-modal]').forEach((el, i) => {
        components.push({
          selector: el.id ? `#${el.id}` : `[role="dialog"]:nth-of-type(${i + 1})`,
          text: el.getAttribute('aria-label') || el.id || 'modal',
          id: el.id || '',
          role: 'modal',
        });
      });

      // Dropdowns
      document.querySelectorAll('[role="listbox"], [role="combobox"], select, .dropdown').forEach((el, i) => {
        components.push({
          selector: el.id ? `#${el.id}` : `[role="listbox"]:nth-of-type(${i + 1})`,
          text: el.getAttribute('aria-label') || el.id || 'dropdown',
          id: el.id || '',
          role: 'dropdown',
        });
      });

      // Tabs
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

    const metadata = await page.evaluate(() => {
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

    return {
      type: 'web',
      url,
      forms,
      buttons,
      links,
      inputs,
      navigation,
      interactiveComponents,
      metadata,
    };
  } finally {
    await browser.close();
  }
}

async function discoverApi(url: string): Promise<DiscoverResult> {
  const endpoints: ApiDiscoveryResult[] = [];

  // Try OPTIONS on the base URL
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

  // Probe common API spec paths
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
  };
}

export async function discover(params: DiscoverParams): Promise<DiscoverResult> {
  const { url, type } = params;

  if (type === 'api') {
    return discoverApi(url);
  }

  if (type === 'web') {
    return discoverWeb(url);
  }

  // Auto-detect: if URL looks like an API endpoint, try API discovery
  const isLikelyApi = url.includes('/api') || url.includes('/graphql') || url.includes('/swagger') || url.includes('/openapi');
  return isLikelyApi ? discoverApi(url) : discoverWeb(url);
}
