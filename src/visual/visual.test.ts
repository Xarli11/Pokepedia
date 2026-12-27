import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { typeColors, typeTranslations } from '../utils/pokemon';
import { DISCOVERY_COPY, PRESENTATION_COPY, toLang } from './copy';
import { motifsOf, MOTIFS } from './motifs';
import {
  DEFAULT_PRESENTATION, is3D, PRESENTATION_KEY, PRESENTATIONS, readPresentation, writePresentation,
} from './preferences';
import { createPresentationController } from './presentationController';
import { DEX_SIZE, randomDexId, toDiscovery } from './random';
import { chamberMarkup } from './simpleChamber';
import { effectTypes, TYPE_IDS, type TypeId } from './types';
import type { SearchIndexFile } from '../utils/searchTypes';

const json = <T>(path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  return () => store;
}
const blocked = () => { throw new Error('SecurityError'); };

describe('presentation preference', () => {
  it('defaults to the elemental chamber, which needs no 3D', () => {
    expect(DEFAULT_PRESENTATION).toBe('elemental');
    expect(readPresentation(memoryStorage())).toBe('elemental');
    expect(is3D(DEFAULT_PRESENTATION)).toBe(false);
    expect(PRESENTATIONS.filter(is3D)).toEqual(['portal', 'holographic', 'holo-elemental']);
  });

  it('persists every valid choice, including Original', () => {
    const storage = memoryStorage();
    for (const value of PRESENTATIONS) {
      writePresentation(storage, value);
      expect(readPresentation(storage)).toBe(value);
    }
  });

  it.each(['', 'PORTAL', 'combined', '{"v":1}', 'null'])('ignores the corrupted value %j', (raw) => {
    expect(readPresentation(memoryStorage({ [PRESENTATION_KEY]: raw }))).toBe('elemental');
  });

  it('survives an inaccessible localStorage', () => {
    expect(readPresentation(blocked)).toBe('elemental');
    expect(() => writePresentation(blocked, 'portal')).not.toThrow();
  });

  it('uses the project key namespace', () => {
    expect(PRESENTATION_KEY).toBe('pokepedia_presentation');
  });
});

describe('effect types', () => {
  it('keeps one or two known types in order', () => {
    expect(effectTypes(['fire', 'flying'])).toEqual(['fire', 'flying']);
    expect(effectTypes(['Water'])).toEqual(['water']);
    expect(effectTypes(['dragon', 'ground', 'steel'])).toEqual(['dragon', 'ground']);
  });

  it('falls back safely on unknown or missing data', () => {
    for (const input of [[], [''], ['stellar'], ['???'], [undefined, null]]) expect(effectTypes(input)).toEqual(['normal']);
    expect(effectTypes(['stellar', 'ghost'])).toEqual(['ghost']);
    expect(effectTypes(['fire', 'fire'])).toEqual(['fire']);
  });
});

describe('elemental chamber', () => {
  it('gives all 18 types their own motif and colour', () => {
    expect(TYPE_IDS).toHaveLength(18);
    for (const type of TYPE_IDS) {
      expect(MOTIFS[type].length).toBeGreaterThan(0);
      const markup = chamberMarkup([type], typeColors);
      expect(markup).toContain(typeColors[type]);
      for (const motif of MOTIFS[type]) expect(markup).toContain(`class="m-${motif}"`);
      expect(markup).not.toMatch(/undefined|NaN/);
    }
  });

  it('draws both types of a dual typing, the second one quieter', () => {
    expect(motifsOf(['fire', 'flying']).map((m) => [m.motif, m.strength])).toEqual([['embers', 1], ['currents', 0.6]]);
    const markup = chamberMarkup(['electric', 'steel'], typeColors);
    expect(markup).toContain('class="m-arcs"');
    expect(markup).toContain('class="m-plates"');
  });

  it('never yields empty markup for any pair of types', () => {
    for (const a of TYPE_IDS) for (const b of TYPE_IDS) {
      if (a !== b) expect(chamberMarkup([a, b] as TypeId[], typeColors)).toContain('<span');
    }
  });
});

describe('presentation controller', () => {
  function setup(o: { webgl?: boolean; fail?: boolean } = {}) {
    const log = { loaded: [] as string[], disposed: 0, fallback: false };
    let queue: (() => void)[] = [];
    let report: (() => void) | undefined;
    const resolvers: (() => void)[] = [];
    const controller = createPresentationController({
      canRender3D: () => o.webgl ?? true,
      schedule: (run) => queue.push(run),
      load: (kind, onError) => {
        log.loaded.push(kind);
        report = onError;
        return new Promise((resolve, reject) => resolvers.push(() => (o.fail ? reject(new Error('chunk')) : resolve({ dispose: () => log.disposed++ }))));
      },
      onState: (fallback) => { log.fallback = fallback; },
    });
    const flush = async () => {
      queue.splice(0).forEach((run) => run());
      resolvers.splice(0).forEach((run) => run());
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return { controller, log, flush, contextLost: () => report?.(), queued: () => queue.length };
  }

  it('loads nothing for the default and the original presentations', async () => {
    const t = setup();
    t.controller.show('elemental');
    t.controller.show('original');
    await t.flush();
    expect(t.log.loaded).toEqual([]);
    expect(t.queued()).toBe(0);
  });

  it('loads a 3D choice only when chosen, after the page is idle', async () => {
    const t = setup();
    t.controller.show('portal');
    expect(t.log.loaded).toEqual([]);
    await t.flush();
    expect(t.log.loaded).toEqual(['portal']);
    expect(t.log.fallback).toBe(false);
  });

  it('disposes the previous scene on every change and on leaving the page', async () => {
    const t = setup();
    for (let i = 0; i < 12; i++) {
      t.controller.show(i % 2 ? 'portal' : 'holographic');
      await t.flush();
    }
    expect(t.log.disposed).toBe(11);
    t.controller.destroy();
    expect(t.log.disposed).toBe(12);
    t.controller.show('portal');
    await t.flush();
    expect(t.log.loaded).toHaveLength(12);
  });

  it('disposes a scene that finishes loading after the choice changed', async () => {
    const t = setup();
    let release!: () => void;
    let disposed = 0;
    const controller = createPresentationController({
      canRender3D: () => true,
      schedule: (run) => run(),
      load: () => new Promise((resolve) => { release = () => resolve({ dispose: () => disposed++ }); }),
      onState: () => {},
    });
    controller.show('portal');
    controller.show('original');
    release();
    await t.flush();
    expect(disposed).toBe(1);
  });

  it.each([
    ['there is no WebGL', { webgl: false }],
    ['the chunk or the scene fails', { fail: true }],
  ])('falls back to the elemental chamber when %s', async (_, options) => {
    const t = setup(options);
    t.controller.show('holo-elemental');
    await t.flush();
    expect(t.log.fallback).toBe(true);
    t.controller.show('elemental');
    expect(t.log.fallback).toBe(false);
  });

  it('falls back and releases the scene when the context is lost later', async () => {
    const t = setup();
    t.controller.show('portal');
    await t.flush();
    t.contextLost();
    expect(t.log.fallback).toBe(true);
    expect(t.log.disposed).toBe(1);
  });
});

describe('random discovery', () => {
  const index = (lang: string) => json<SearchIndexFile>(`../data/generated/search-index.${lang}.json`).rows;

  it('draws from the whole National Dex, never the same one twice in a row', () => {
    expect(randomDexId(() => 0)).toBe(1);
    expect(randomDexId(() => 0.999999)).toBe(DEX_SIZE);
    expect(randomDexId(() => 0, 1)).toBe(2);
    expect(randomDexId(() => 0.999999, DEX_SIZE)).toBe(1);
  });

  it('covers exactly the species the generated catalog knows, each with a name in both languages', () => {
    for (const lang of ['es', 'en']) {
      expect(json<{ apiCount: number }>(`../data/generated/pokemon.${lang}.json`).apiCount).toBe(DEX_SIZE);
      const named = new Set(index(lang).filter((r) => r[0] === 'p' && r[2]).map((r) => r[3]));
      for (let id = 1; id <= DEX_SIZE; id++) expect(named.has(id), `${lang} #${id}`).toBe(true);
    }
  });

  it.each(['es', 'en'])('builds the card from the real data (%s)', (lang) => {
    const card = toDiscovery(lang, {
      id: 6, name: 'charizard', is_default: true, species: { name: 'charizard' },
      types: [{ slot: 2, type: { name: 'flying' } }, { slot: 1, type: { name: 'fire' } }],
    }, index(lang));
    expect(card).toMatchObject({ id: 6, name: 'Charizard', types: ['fire', 'flying'], href: `/${lang}/pokemon/charizard/` });
    expect(card.artwork).toContain('/official-artwork/6.png');
    expect(typeTranslations[lang][card.types[0]]).toBe(lang === 'es' ? 'Fuego' : 'Fire');
  });

  it('links a default variety to its species URL and survives a missing index', () => {
    const card = toDiscovery('es', { id: 386, name: 'deoxys-normal', is_default: true, species: { name: 'deoxys' } }, null);
    expect(card.href).toBe('/es/pokemon/deoxys/');
    expect(card.name).toBeTruthy();
    expect(card.types).toEqual([]);
  });
});

describe('interface text', () => {
  it('is complete in Spanish and English', () => {
    expect(Object.keys(DISCOVERY_COPY.en)).toEqual(Object.keys(DISCOVERY_COPY.es));
    for (const lang of ['es', 'en'] as const) {
      expect(Object.keys(PRESENTATION_COPY[lang].options)).toEqual([...PRESENTATIONS]);
      for (const value of [...Object.values(DISCOVERY_COPY[lang]), ...Object.values(PRESENTATION_COPY[lang].options)]) expect(value).toBeTruthy();
    }
    expect(toLang('en')).toBe('en');
    expect(toLang(undefined)).toBe('es');
  });
});

/** Follows static (not dynamic, not type-only) imports from a module. */
function staticImports(entry: string): string[] {
  const seen = new Set<string>();
  const external: string[] = [];
  const walk = (url: URL) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const [, typeOnly, spec] of source.matchAll(/^\s*import\s+(type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      if (typeOnly || spec.endsWith('.css') || spec.includes('.css?')) continue;
      if (!spec.startsWith('.')) external.push(spec);
      else if (!spec.endsWith('.json')) walk(new URL(spec.endsWith('.ts') ? spec : `${spec}.ts`, url));
    }
  };
  walk(new URL(entry, import.meta.url));
  return external;
}

describe('deferred loading', () => {
  it.each(['./presentation.ts', './evolution.ts', './discovery/dialog.ts', './random.ts'])('%s pulls in no 3D code until it is asked for', (entry) => {
    expect(staticImports(entry).filter((s) => s.startsWith('three'))).toEqual([]);
  });

  it('the 3D entry points are the ones that do', () => {
    expect(staticImports('./mountPresentation.ts').some((s) => s.startsWith('three'))).toBe(true);
  });

  it('pages reach the dialog and the 3D presentations through dynamic imports only', () => {
    const layout = readFileSync(new URL('../layouts/Layout.astro', import.meta.url), 'utf8');
    expect(layout).toContain("await import('../visual/discovery/dialog')");
    expect(layout).not.toMatch(/^\s*import\s.*visual\/(discovery|three|mountPresentation)/m);
    const presentation = readFileSync(new URL('./presentation.ts', import.meta.url), 'utf8');
    expect(presentation).toContain("await import('./mountPresentation')");
    expect(presentation).toContain("await import('./evolution')");
  });
});
