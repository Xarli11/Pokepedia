// Lazy chunk, loaded when the random button is pressed: the discovery dialog.
// Three.js is a further chunk, only when the arrival is actually animated.
import { typeColors, typeTranslations } from '../../utils/pokemon';
import { fetchPokeApiJson, POKEAPI_BASE } from '../../utils/pokeapiClient';
import { loadSearchIndex } from '../../utils/searchUi';
import { DISCOVERY_COPY, toLang } from '../copy';
import { randomDexId, toDiscovery, type Discovery, type RandomPokemonData } from '../random';
import { hasWebGL, prefersReducedMotion } from '../support';
import { effectTypes } from '../types';
import type { Stage } from '../three/stage';
// Inline so Astro doesn't add these rules to every page's HTML: they arrive with the chunk.
import styles from './discovery.css?inline';

export interface DiscoveryOptions {
  lang: string;
  searchVersion: string;
  /** gets the focus back when the dialog closes */
  opener: HTMLElement | null;
}

const BALL = '<svg class="visual-mark" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><circle cx="12" cy="12" r="3" fill="#10b981"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function openDiscovery({ lang, searchVersion, opener }: DiscoveryOptions): void {
  if (document.querySelector('.visual-dialog')) return;
  const copy = DISCOVERY_COPY[toLang(lang)];

  if (!document.querySelector('style[data-visual-discovery]')) {
    const style = el('style', '', styles);
    style.dataset.visualDiscovery = '';
    document.head.append(style);
  }

  const dialog = el('dialog', 'visual-dialog');
  dialog.setAttribute('aria-label', copy.title);
  dialog.tabIndex = -1;
  dialog.autofocus = true;
  const close = el('button', 'visual-close');
  close.type = 'button';
  close.setAttribute('aria-label', copy.close);
  close.innerHTML = CLOSE;
  const area = el('div', 'visual-stage');
  const info = el('div', 'visual-info');
  const who = el('div', 'visual-who');
  who.setAttribute('aria-live', 'polite');
  const actions = el('div', 'visual-actions');
  const button = (label: string, className = '') => {
    const node = el('button', `visual-btn ${className}`, label);
    node.type = 'button';
    return node;
  };
  const skip = button(copy.skip, 'visual-primary');
  const link = el('a', 'visual-btn visual-btn-solid visual-primary', copy.open);
  const replay = button(copy.replay);
  const next = button(copy.next);
  actions.append(skip, link, replay, next);
  info.append(who, actions);
  dialog.append(close, area, info);

  let stage: Stage | null = null;
  /** Every new Pokémon (or closing) makes older async work irrelevant. */
  let run = 0;
  let current: Discovery | undefined;
  const leaving = new AbortController();

  const stop = () => {
    run++;
    stage?.dispose();
    stage = null;
  };

  /** Buttons without a use are removed from the grid, never left as invisible gaps. */
  const layout = (state: 'loading' | 'playing' | 'done' | 'failed', animated = false) => {
    const hadFocus = document.activeElement === skip;
    info.classList.toggle('visual-done', state !== 'playing');
    skip.hidden = state !== 'playing';
    link.hidden = state !== 'done';
    replay.hidden = !animated || state === 'loading' || state === 'failed';
    next.hidden = state === 'loading';
    actions.classList.toggle('visual-single', replay.hidden);
    if (hadFocus && !link.hidden) link.focus();
  };

  const message = (text: string) => {
    who.replaceChildren(el('p', 'visual-num', text));
    area.innerHTML = BALL;
  };

  const describe = (pokemon: Discovery) => {
    const types = el('p', 'visual-types');
    for (const type of pokemon.types) {
      const chip = el('span', '', typeTranslations[toLang(lang)][type] ?? type);
      chip.style.background = typeColors[type] ?? '#64748b';
      types.append(chip);
    }
    who.replaceChildren(
      el('p', 'visual-num', `#${String(pokemon.id).padStart(4, '0')}`),
      el('p', 'visual-name', pokemon.name),
      types,
    );
    link.href = pokemon.href;
  };

  const picture = (pokemon: Discovery) => {
    const img = el('img');
    img.src = pokemon.artwork;
    img.alt = pokemon.name;
    return img;
  };

  const still = (pokemon: Discovery) => {
    area.replaceChildren(picture(pokemon));
    layout('done');
  };

  const arrive = async (pokemon: Discovery, mine: number) => {
    area.innerHTML = BALL;
    layout('playing', true);
    try {
      // The artwork first: the arrival never starts on an image that isn't there.
      const preload = new Image();
      preload.crossOrigin = 'anonymous';
      preload.src = pokemon.artwork;
      const [{ mountStage }, { default: factory }] = await Promise.all([
        import('../three/stage'),
        import('../three/scenes/discovery'),
        preload.decode(),
      ]);
      if (mine !== run) return;
      const host = el('div', 'visual-layer');
      area.append(host);
      stage = mountStage(host, {
        factory,
        input: { id: pokemon.id, types: effectTypes(pokemon.types), dark: document.documentElement.classList.contains('dark') },
        density: 0.45,
        speed: 1.45,
        artworkUrl: () => pokemon.artwork,
        onEvent: (event, payload) => {
          if (event === 'phase' && (payload as { done: boolean }).done && mine === run) layout('done', true);
        },
        onError: () => { if (mine === run) { stop(); still(pokemon); } },
      });
      setTimeout(() => area.querySelector(':scope > .visual-mark')?.remove(), 500);
    } catch {
      if (mine === run) still(pokemon);
    }
  };

  const discover = async () => {
    stop();
    const mine = run;
    message(copy.loading);
    layout('loading');
    try {
      const id = randomDexId(Math.random, current?.id);
      const [data, index] = await Promise.all([
        fetchPokeApiJson<RandomPokemonData>(`${POKEAPI_BASE}/pokemon/${id}`),
        loadSearchIndex(lang, searchVersion).catch(() => null),
      ]);
      if (mine !== run) return;
      const pokemon = toDiscovery(lang, data, index && index.entries.map((entry) => entry.row));
      current = pokemon;
      describe(pokemon);
      if (prefersReducedMotion() || !hasWebGL()) still(pokemon);
      else await arrive(pokemon, mine);
    } catch {
      if (mine !== run) return;
      message(copy.failed);
      layout('failed');
    }
  };

  skip.addEventListener('click', () => {
    if (stage) {
      stage.action('skip');
      layout('done', true);
    } else if (current) {
      run++; // skipped before the 3D arrived: don't start it afterwards
      still(current);
    }
  });
  replay.addEventListener('click', () => {
    if (!stage) return;
    layout('playing', true);
    stage.action('play');
  });
  next.addEventListener('click', () => void discover());
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    stop();
    leaving.abort();
    dialog.remove();
    opener?.focus();
  });
  document.addEventListener('astro:before-swap', () => dialog.close(), { signal: leaving.signal });

  document.body.append(dialog);
  dialog.showModal();
  void discover();
}
