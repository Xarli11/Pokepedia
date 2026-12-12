import { describe, it, expect } from 'vitest';
import type { APIContext, MiddlewareNext } from 'astro';
import { isNoindexHost, onRequest } from './middleware';

function run(href: string, response: Response = new Response('ok', { status: 200 })) {
  const url = new URL(href);
  const context = {
    request: new Request(url),
    routePattern: url.pathname === '/' ? '/' : '/[lang]',
    params: { lang: url.pathname.split('/')[1] },
    redirect: (location: string, status: number) => new Response(null, { status, headers: { Location: location } }),
  } as unknown as APIContext;
  return onRequest(context, (async () => response) as unknown as MiddlewareNext) as Promise<Response>;
}

describe('X-Robots-Tag on alternate hosts', () => {
  it('never marks production, whatever the page', async () => {
    for (const host of ['pokepedia.app', 'www.pokepedia.app']) {
      expect(isNoindexHost(host)).toBe(false);
      for (const path of ['/', '/es/', '/es/pokemon/pikachu/', '/xx/']) {
        expect((await run(`https://${host}${path}`)).headers.get('X-Robots-Tag'), `${host}${path}`).toBeNull();
      }
    }
    expect(isNoindexHost('localhost')).toBe(false);
    expect(isNoindexHost('pages.dev.example.com')).toBe(false);
    expect(isNoindexHost('latest.pokepedia.app')).toBe(false);
  });

  it('marks the experimental and pages.dev hosts: pages, redirects and 404s', async () => {
    for (const host of ['test.pokepedia.app', 'pokepedia-ean.pages.dev', 'abc123.pokepedia-test.pages.dev']) {
      for (const path of ['/', '/es/pokemon/pikachu/', '/xx/']) {
        expect((await run(`https://${host}${path}`)).headers.get('X-Robots-Tag'), `${host}${path}`).toBe('noindex');
      }
    }
  });

  it('keeps status, body and headers, also of an immutable (edge-cached) response', async () => {
    const cached = await fetch('data:text/plain,cached');
    const res = await run('https://test.pokepedia.app/es/', cached);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(await res.text()).toBe('cached');
  });
});
