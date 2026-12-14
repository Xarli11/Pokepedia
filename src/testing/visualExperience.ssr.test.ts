import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import PokemonPage from '../pages/[lang]/pokemon/[name].astro';
import { SITE_URL } from '../utils/seo';
import { typeColors } from '../utils/pokemon';

// The visual layer is decoration over server HTML. Without any JavaScript the
// artwork, the data and the evolution chain must all be there. Fixtures only.

const API = 'https://pokeapi.co/api/v2';
const SHOWDOWN = 'https://play.pokemonshowdown.com/data/pokedex.json';

/** name -> [dex id, types] */
const SPECIES: Record<string, [number, string[]]> = {
  bulbasaur: [1, ['Grass', 'Poison']], ivysaur: [2, ['Grass', 'Poison']], venusaur: [3, ['Grass', 'Poison']],
  charmander: [4, ['Fire']], charmeleon: [5, ['Fire']], charizard: [6, ['Fire', 'Flying']],
  eevee: [133, ['Normal']], vaporeon: [134, ['Water']], jolteon: [135, ['Electric']], flareon: [136, ['Fire']], espeon: [196, ['Psychic']],
  umbreon: [197, ['Dark']], leafeon: [470, ['Grass']], glaceon: [471, ['Ice']], sylveon: [700, ['Fairy']],
  tyrogue: [236, ['Fighting']], hitmonlee: [106, ['Fighting']], hitmonchan: [107, ['Fighting']], hitmontop: [237, ['Fighting']],
  ralts: [280, ['Psychic', 'Fairy']], kirlia: [281, ['Psychic', 'Fairy']], gardevoir: [282, ['Psychic', 'Fairy']], gallade: [475, ['Psychic', 'Fighting']],
  wurmple: [265, ['Bug']], silcoon: [266, ['Bug']], beautifly: [267, ['Bug', 'Flying']], cascoon: [268, ['Bug']], dustox: [269, ['Bug', 'Poison']],
  tauros: [128, ['Normal']], shedinja: [292, ['Bug', 'Ghost']],
};

type Tree = [name: string, ...kids: Tree[]];
const CHAINS: Record<string, Tree> = {
  bulbasaur: ['bulbasaur', ['ivysaur', ['venusaur']]],
  charmander: ['charmander', ['charmeleon', ['charizard']]],
  eevee: ['eevee', ['vaporeon'], ['jolteon'], ['flareon'], ['espeon'], ['umbreon'], ['leafeon'], ['glaceon'], ['sylveon']],
  tyrogue: ['tyrogue', ['hitmonlee'], ['hitmonchan'], ['hitmontop']],
  ralts: ['ralts', ['kirlia', ['gardevoir'], ['gallade']]],
  wurmple: ['wurmple', ['silcoon', ['beautifly']], ['cascoon', ['dustox']]],
  tauros: ['tauros'],
};

const chainNode = ([name, ...kids]: Tree, root: boolean): object => ({
  species: { name, url: `${API}/pokemon-species/${SPECIES[name][0]}/` },
  evolution_details: root ? [] : [{ trigger: { name: 'level-up' }, min_level: 20, ...(name.startsWith('hitmon') ? { relative_physical_stats: name === 'hitmonlee' ? 1 : -1 } : {}) }],
  evolves_to: kids.map((k) => chainNode(k, false)),
});

function fixtures(slug: string): Record<string, unknown> {
  const [id, types] = SPECIES[slug];
  const detail = {
    id, name: slug, height: 6, weight: 69,
    species: { name: slug, url: `${API}/pokemon-species/${id}/` },
    types: types.map((t, i) => ({ slot: i + 1, type: { name: t.toLowerCase() } })),
    stats: ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'].map((s) => ({ base_stat: 60, stat: { name: s } })),
    abilities: [], moves: [], sprites: {},
  };
  const chain = Object.values(CHAINS).find((c) => JSON.stringify(c).includes(`"${slug}"`))!;
  return {
    [SHOWDOWN]: Object.fromEntries(Object.entries(SPECIES).map(([name, [, t]]) => [name, { types: t, abilities: {} }])),
    [`${API}/pokemon/${slug}`]: detail,
    [`${API}/pokemon-species/${id}`]: {
      name: slug, names: [], flavor_text_entries: [], evolution_chain: { url: `${API}/evolution-chain/${chain[0]}/` },
      varieties: [{ is_default: true, pokemon: { name: slug, url: `${API}/pokemon/${id}/` } }],
    },
    [`${API}/evolution-chain/${chain[0]}`]: { chain: chainNode(chain, true) },
    [`${API}/ability?limit=100000`]: { count: 0, next: null, results: [] },
  };
}

let requested: string[] = [];
let current: Record<string, unknown> = {};
beforeEach(() => {
  requested = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input).replace(/\/$/, '');
    requested.push(url);
    const data = current[url];
    if (data === undefined) return { ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '' } as unknown as Response;
    return { ok: true, status: 200, headers: new Headers(), json: async () => data, text: async () => JSON.stringify(data) } as unknown as Response;
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function render(slug: string, lang = 'es') {
  current = fixtures(slug);
  const html = await (await AstroContainer.create()).renderToString(PokemonPage, {
    params: { lang, name: slug },
    request: new Request(`${SITE_URL}/${lang}/pokemon/${slug}/`),
  });
  return html.replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, '');
}

describe.each(['es', 'en'])('Pokémon page without JavaScript (%s)', (lang) => {
  it('keeps one real artwork image, with its alt text, inside the presentation frame', async () => {
    const html = await render('charizard', lang);
    expect(html.match(/id="pokemon-image"/g)).toHaveLength(1);
    expect(html).toMatch(/<img id="pokemon-image" src="[^"]+official-artwork\/6\.png"[^>]*alt="charizard"/);
    expect(html).toMatch(/data-visual-frame data-types="fire,flying"/);
  });

  it('renders the default chamber on the server, hidden from assistive technology', async () => {
    const html = await render('charizard', lang);
    expect(html).toContain('<div class="visual-layer visual-chamber" aria-hidden="true">');
    expect(html).toContain('class="m-embers"');
    expect(html).toContain('class="m-currents"');
    // the types stay as readable links
    expect(html).toContain(`href="/${lang}/tipo/fire/"`);
    expect(html).toContain(`href="/${lang}/tipo/flying/"`);
  });

  it('offers the five presentations in the page language', async () => {
    const html = await render('charizard', lang);
    const options = [...html.matchAll(/<option value="(original|elemental|portal|holographic|holo-elemental)"[^>]*>([^<]+)</g)].map((m) => m[2]);
    expect(options).toEqual(lang === 'es'
      ? ['Original', 'Cámara elemental', 'Portal elemental', 'Cámara holográfica', 'Cámara holográfica elemental']
      : ['Original', 'Elemental chamber', 'Elemental portal', 'Holographic chamber', 'Elemental holographic chamber']);
    expect(html).toContain(lang === 'es' ? '>Presentación<' : '>Presentation<');
  });

  it('offers the discovery on mobile from the search dialog, hidden from md up', async () => {
    const html = await render('charizard', lang);
    const block = html.match(/<div class="(md:hidden[^"]*)"[^>]*>\s*<button type="button" id="discover-mobile-btn"[\s\S]*?<\/button>/);
    expect(block).toBeTruthy();
    expect(block![0]).toContain(lang === 'es' ? 'Descubrir un Pokémon al azar' : 'Discover a random Pokémon');
  });

  it('leaves canonical and alternates untouched', async () => {
    const html = await render('charizard', lang);
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/${lang}/pokemon/charizard/"`);
    expect(html).not.toContain('presentation=');
  });
});

describe('evolution chain markup', () => {
  const expected: [string, string, [string, string | undefined][]][] = [
    ['linear', 'bulbasaur', [['bulbasaur', undefined], ['ivysaur', 'bulbasaur'], ['venusaur', 'ivysaur']]],
    ['linear', 'charmander', [['charmander', undefined], ['charmeleon', 'charmander'], ['charizard', 'charmeleon']]],
    ['eight branches', 'eevee', [['eevee', undefined], ...['vaporeon', 'jolteon', 'flareon', 'espeon', 'umbreon', 'leafeon', 'glaceon', 'sylveon'].map((n) => [n, 'eevee'] as [string, string])]],
    ['stat requirements', 'tyrogue', [['tyrogue', undefined], ['hitmonlee', 'tyrogue'], ['hitmonchan', 'tyrogue'], ['hitmontop', 'tyrogue']]],
    ['nested branch', 'ralts', [['ralts', undefined], ['kirlia', 'ralts'], ['gardevoir', 'kirlia'], ['gallade', 'kirlia']]],
    ['two parallel branches', 'wurmple', [['wurmple', undefined], ['silcoon', 'wurmple'], ['beautifly', 'silcoon'], ['cascoon', 'wurmple'], ['dustox', 'cascoon']]],
    ['no evolution', 'tauros', [['tauros', undefined]]],
  ];

  it.each(expected)('%s (%s): every node knows its parent and stays a real link', async (_, slug, nodes) => {
    const html = await render(slug);
    const found = [...html.matchAll(/<div data-evo-node="([^"]+)"(?: data-evo-parent="([^"]+)")? data-evo-color="([^"]+)"/g)];
    expect(found.map((m) => [m[1], m[2]])).toEqual(nodes);
    for (const [name] of nodes) {
      expect(html).toContain(`href="/es/pokemon/${name}/"`);
      expect(found.find((m) => m[1] === name)![3]).toBe(typeColors[SPECIES[name][1][0].toLowerCase()]);
    }
    expect(html.match(/data-evo-root/g)).toHaveLength(1);
  });

  it('keeps the requirements as text', async () => {
    const html = await render('tyrogue');
    expect(html).toContain('Atk &gt; Def');
    expect(html).toContain('Def &gt; Atk');
  });

  it('colours the connections without a single extra request', async () => {
    await render('ivysaur'); // not rendered above, so nothing of it is cached
    expect(requested.filter((u) => u.startsWith(`${API}/pokemon/`))).toEqual([`${API}/pokemon/ivysaur`]);
    expect(requested.filter((u) => u === SHOWDOWN).length).toBeLessThanOrEqual(1);
  });
});
