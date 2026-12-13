// The www redirect as the built Worker serves it, in workerd (via Miniflare).
// Hermetic: any outbound request is counted and refused. Needs a build.
//
//   node scripts/workerd-redirect-check.mjs [path/to/_worker.js]
import { Miniflare } from 'miniflare';
import { readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(process.argv[2] ?? path.join(project, 'dist/_worker.js'));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const modules = walk(root)
  .filter((f) => /\.(m?js|wasm)$/.test(f))
  .sort((a, b) => (path.relative(root, b) === 'index.js') - (path.relative(root, a) === 'index.js'))
  .map((f) => ({ type: f.endsWith('.wasm') ? 'CompiledWasm' : 'ESModule', path: f }));

let outbound = 0;
const mf = new Miniflare({
  modules,
  modulesRoot: root,
  compatibilityDate: '2025-01-01',
  compatibilityFlags: ['nodejs_compat'],
  serviceBindings: { ASSETS: () => new Response('asset', { status: 404 }) },
  outboundService: () => {
    outbound++;
    return new Response('no network', { status: 500 });
  },
});
const get = async (url, init) => {
  const res = await mf.dispatchFetch(url, { redirect: 'manual', ...init });
  await res.arrayBuffer();
  return res;
};

try {
  const cases = [
    ['https://www.pokepedia.app/', 'https://pokepedia.app/'],
    ['https://www.pokepedia.app/es/pokemon/pikachu/?a=1&b=%20', 'https://pokepedia.app/es/pokemon/pikachu/?a=1&b=%20'],
    ['http://www.pokepedia.app/es/pokemon/pikachu', 'https://pokepedia.app/es/pokemon/pikachu/'],
    ['https://www.pokepedia.app/es', 'https://pokepedia.app/es/'],
    ['https://www.pokepedia.app/sitemap.xml', 'https://pokepedia.app/sitemap.xml'],
    ['https://www.pokepedia.app/fr/nada/', 'https://pokepedia.app/fr/nada/'],
    ['https://www.pokepedia.app//evil.example', 'https://pokepedia.app//evil.example'],
  ];
  for (const [from, to] of cases) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to, from);
  }
  assert.equal(outbound, 0, 'the redirect must not wait for any upstream');

  // The destination never sends the visitor back, and needs no second slash hop.
  for (const [, to] of cases) {
    const res = await get(to);
    const next = res.headers.get('location') ?? '';
    assert.ok(!next.includes('www.pokepedia.app'), `${to} -> ${next}`);
    assert.ok(![301, 302, 307].includes(res.status) || !next.endsWith(`${new URL(to).pathname}/`), `${to} -> ${next}`);
  }

  // The other hosts behave as before.
  for (const host of ['pokepedia.app', 'pokepedia-ean.pages.dev']) {
    const res = await get(`https://${host}/`, { headers: { 'accept-language': 'en' } });
    assert.equal(res.status, 308, host);
    assert.equal(res.headers.get('location'), '/en/', host);
    assert.equal(res.headers.get('x-robots-tag'), host.endsWith('.pages.dev') ? 'noindex' : null, host);
  }
  console.log(`www redirect: ${cases.length} cases ok, destinations and other hosts unchanged`);
} finally {
  await mf.dispose();
}
