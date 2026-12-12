// Regression check in the real Workers runtime (workerd, via Miniflare): a
// visitor who leaves mid-load must not leave later visitors of the same
// isolate waiting. Hermetic: every outbound request is answered from the
// synthetic fixtures below. Needs a build: `npm run test:workerd`.
//
//   node scripts/workerd-concurrency-check.mjs [path/to/_worker.js]
import { Miniflare } from 'miniflare';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(process.argv[2] ?? path.join(project, 'dist/_worker.js'));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const modules = walk(root)
  .filter((f) => /\.(m?js|wasm)$/.test(f))
  .sort((a, b) => (path.relative(root, b) === 'index.js') - (path.relative(root, a) === 'index.js'))
  .map((f) => ({ type: f.endsWith('.wasm') ? 'CompiledWasm' : 'ESModule', path: f }));

const API = 'https://pokeapi.co/api/v2';
const FAMILY = { pikachu: 25, raichu: 26 };
const named = (name) => ({ name, names: ['es', 'en'].map((l) => ({ name, language: { name: l } })), flavor_text_entries: [], effect_entries: [] });
const ref = (kind, id, name) => ({ name, url: `${API}/${kind}/${id}/` });
const speciesRefs = Object.entries(FAMILY).map(([n, id]) => ref('pokemon-species', id, n));

function pokemon(name, id) {
  return {
    ...named(name), id, is_default: true, height: 4, weight: 60, order: id, base_experience: 100,
    species: ref('pokemon-species', id, name),
    types: [{ slot: 1, type: { name: 'electric', url: `${API}/type/13/` } }],
    stats: ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'].map((s) => ({ base_stat: 50, effort: 0, stat: { name: s } })),
    abilities: [{ slot: 1, is_hidden: false, ability: ref('ability', 9, 'static') }],
    moves: [], held_items: [], forms: [], game_indices: [],
    sprites: { front_default: '', other: { 'official-artwork': { front_default: '' } } },
  };
}

function fixture(url) {
  const { hostname, pathname, search } = new URL(url);
  if (hostname === 'play.pokemonshowdown.com') return { pikachu: { types: ['Electric'], baseStats: { hp: 35 }, abilities: { 0: 'Static' }, tier: 'NFE' } };
  if (hostname !== 'pokeapi.co') return null;
  const [kind, key] = pathname.replace('/api/v2/', '').split('/');
  if (search.includes('limit')) {
    const results = kind.startsWith('pokemon') ? speciesRefs : [ref(kind, 1, kind === 'ability' ? 'static' : `${kind}-one`)];
    return { count: results.length, next: null, results };
  }
  const name = Object.keys(FAMILY).find((n) => n === key || String(FAMILY[n]) === key);
  if (kind === 'pokemon' && name) return pokemon(name, FAMILY[name]);
  if (kind === 'pokemon-species' && name) {
    return {
      ...named(name), id: FAMILY[name], order: FAMILY[name],
      // Present in Spanish, or the page would also ask WikiDex.
      flavor_text_entries: ['es', 'en'].map((l) => ({ flavor_text: name, language: { name: l }, version: { name: 'red' } })),
      generation: ref('generation', 1, 'generation-i'),
      evolution_chain: { url: `${API}/evolution-chain/10/` },
      varieties: [{ is_default: true, pokemon: ref('pokemon', FAMILY[name], name) }],
      genera: [], egg_groups: [], pokedex_numbers: [], form_descriptions: [],
      growth_rate: { name: 'medium' }, capture_rate: 190, base_happiness: 50, gender_rate: 4, hatch_counter: 10,
    };
  }
  if (kind === 'evolution-chain') {
    return { chain: { species: speciesRefs[0], evolves_to: [{ species: speciesRefs[1], evolution_details: [{ item: ref('item', 83, 'thunder-stone'), trigger: { name: 'use-item' } }], evolves_to: [] }] } };
  }
  if (kind === 'ability') return { ...named('static'), id: 9, pokemon: [], generation: ref('generation', 3, 'generation-iii'), effect_changes: [], is_main_series: true };
  if (kind === 'item') return { ...named('leftovers'), id: 211, cost: 4000, category: ref('item-category', 12, 'held-items'), attributes: [], held_by_pokemon: [], sprites: {}, machines: [], game_indices: [] };
  if (kind === 'move') return { ...named('protect'), id: 182, type: { name: 'normal' }, damage_class: { name: 'status' }, power: null, accuracy: null, pp: 10, priority: 4, generation: ref('generation', 2, 'generation-ii'), target: ref('move-target', 7, 'user'), learned_by_pokemon: [], meta: null, stat_changes: [], past_values: [], effect_changes: [], machines: [] };
  if (kind === 'type') return { ...named('electric'), pokemon: [{ slot: 1, pokemon: ref('pokemon', 25, 'pikachu') }] };
  return null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let delayMs = 0;
let failing = 0; // HTTP status upstreams answer with, 0 = healthy
let failingHost = null; // limit the failure to one provider, null = all
let upstreamCalls = 0;

async function outboundService(request) {
  const url = new URL(request.url);
  // OG cards read their fonts from the site's own origin.
  if (url.pathname.startsWith('/fonts/og/')) return new Response(readFileSync(path.join(project, 'public', url.pathname)));
  upstreamCalls++;
  if (delayMs) await sleep(delayMs);
  if (failing && (!failingHost || url.hostname === failingHost)) return new Response('down', { status: failing });
  const body = fixture(request.url);
  return body ? Response.json(body) : new Response('nf', { status: 404 });
}

async function withIsolate(run) {
  const mf = new Miniflare({
    modules, modulesRoot: root, compatibilityDate: '2025-09-01', compatibilityFlags: ['nodejs_compat'], outboundService,
    serviceBindings: { ASSETS: () => new Response('nf', { status: 404 }) },
    handleRuntimeStdio: (stdout, stderr) => { stdout.resume(); stderr.resume(); },
  });
  try {
    return await run(await mf.ready);
  } finally {
    await mf.dispose();
  }
}

function get(base, pagePath, { abortAfter, timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const done = (status) => resolve({ status, ms: Date.now() - started });
    const req = http.get(new URL(pagePath, base), (res) => { res.resume(); res.on('end', () => done(res.statusCode)); });
    req.on('error', (e) => done(e.message));
    req.setTimeout(timeout, () => req.destroy(new Error('HUNG')));
    if (abortAfter) setTimeout(() => req.destroy(new Error('aborted')), abortAfter);
  });
}

let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
};
const show = (r) => `${r.status} ${r.ms}ms`;

// [abandoned page, pages the next visitors ask for]
const ABANDON = [
  ['/es/pokemon/pikachu/', ['/es/pokemon/pikachu/', '/en/pokemon/pikachu/', '/es/pokemon/raichu/']],
  ['/es/habilidades/static/', ['/es/habilidades/static/']],
  ['/es/movimientos/protect/', ['/es/movimientos/protect/']],
  ['/es/objetos/leftovers/', ['/es/objetos/leftovers/']],
  ['/es/tipo/electric/', ['/es/tipo/electric/']],
  ['/sitemap.xml', ['/sitemap.xml']],
  ['/og/v1/es/pokemon/pikachu.png/', ['/og/v1/es/pokemon/pikachu.png/']],
  ['/es/movimientos/', ['/es/movimientos/', '/search-index/es.json/']],
];

for (const [page, next] of ABANDON) {
  for (const abortAfter of [20, 150, 600]) {
    await withIsolate(async (base) => {
      delayMs = 400;
      const first = get(base, page, { abortAfter });
      await sleep(abortAfter + 50);
      const second = await Promise.all(next.map((p) => get(base, p)));
      await first;
      delayMs = 0;
      const third = await Promise.all(next.map((p) => get(base, p)));
      const all = [...second, ...third];
      check(all.every((r) => r.status === 200), `abandoned ${page} at ${abortAfter}ms -> ${all.map(show).join(', ')}`);
    });
  }
}

await withIsolate(async (base) => {
  delayMs = 200;
  upstreamCalls = 0;
  const results = await Promise.all(Array.from({ length: 10 }, () => get(base, '/es/pokemon/pikachu/')));
  const cold = upstreamCalls;
  upstreamCalls = 0;
  const warm = await get(base, '/es/pokemon/pikachu/');
  check(results.every((r) => r.status === 200) && warm.status === 200 && upstreamCalls === 0,
    `10 concurrent cold requests all 200 (${cold} upstream calls), next one served from cache (${upstreamCalls})`);
});

await withIsolate(async (base) => {
  delayMs = 0;
  failing = 503;
  const down = await get(base, '/es/pokemon/pikachu/');
  failing = 0;
  const back = await get(base, '/es/pokemon/pikachu/');
  check(down.status === 503 && back.status === 200, `upstream down -> ${down.status}, recovered -> ${back.status}`);
});

// Concurrent requests hitting a fast failure (PokeAPI rate limit) must not
// poison the isolate either: this needs no visitor to leave.
await withIsolate(async (base) => {
  delayMs = 0;
  failing = 429;
  failingHost = 'pokeapi.co';
  await Promise.all([get(base, '/es/pokemon/pikachu/'), get(base, '/es/pokemon/pikachu/')]);
  failing = 0;
  failingHost = null;
  await sleep(1500);
  const next = await get(base, '/es/pokemon/pikachu/');
  check(next.status === 200, `after 2 concurrent 429s -> ${show(next)}`);
});

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
