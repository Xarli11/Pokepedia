// Browser side of the Pokémon page presentation. The default chamber is already in
// the HTML; this remembers the choice and loads Three.js only for the 3D ones.
import { is3D, isPresentation, readPresentation, writePresentation, type Presentation } from './preferences';
import { createPresentationController } from './presentationController';
import { hasWebGL, prefersReducedMotion } from './support';

const storage = () => window.localStorage;
/** Kept in memory too, so the choice survives navigation when storage is blocked. */
let current: Presentation = readPresentation(storage);
let cleanup: (() => void) | null = null;
let chainCleanup: (() => void) | null = null;

/** The evolution chain sits far down the page: its connections load as it comes near. */
function watchChain(root: HTMLElement): () => void {
  let dispose: (() => void) | undefined;
  let gone = false;
  const near = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    try {
      const { enrichChain } = await import('./evolution');
      if (!gone) dispose = enrichChain(root);
    } catch { /* the chain is complete without the drawn connections */ }
  }, { rootMargin: '600px' });
  near.observe(root);
  return () => { gone = true; near.disconnect(); dispose?.(); };
}

/** Deferred so no 3D code competes with the page's own load. */
function whenIdle(run: () => void) {
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 800 }) : setTimeout(run, 200));
  if (document.readyState === 'complete') idle();
  else addEventListener('load', idle, { once: true });
}

function init() {
  teardown();
  const chain = document.querySelector<HTMLElement>('[data-evo-root]');
  if (chain) chainCleanup = watchChain(chain);
  const frame = document.querySelector<HTMLElement>('[data-visual-frame]');
  const select = document.querySelector<HTMLSelectElement>('#presentation-select');
  const status = document.querySelector<HTMLElement>('#presentation-status');
  if (!frame || !select) return;

  const controller = createPresentationController({
    canRender3D: hasWebGL,
    schedule: whenIdle,
    load: async (kind, onError) => {
      const { mountPresentation } = await import('./mountPresentation');
      return mountPresentation(kind, frame, { onError, still: prefersReducedMotion() });
    },
    onState: (fallback) => {
      frame.toggleAttribute('data-fallback', fallback);
      if (status) status.textContent = fallback ? status.dataset.unavailable ?? '' : '';
    },
  });
  const apply = () => {
    document.documentElement.dataset.presentation = current;
    controller.show(current);
  };

  const onChange = () => {
    if (!isPresentation(select.value)) return;
    current = select.value;
    writePresentation(storage, current);
    apply();
  };
  select.value = current;
  select.addEventListener('change', onChange);

  // CSS animations keep running off screen unless told otherwise.
  const chamber = frame.querySelector('.visual-chamber');
  const visibility = new IntersectionObserver(([e]) => chamber?.classList.toggle('visual-off', !e.isIntersecting));
  visibility.observe(frame);

  // 3D scenes bake the theme palette and the motion preference in: rebuild on change.
  const rebuild = () => { if (is3D(current)) controller.show(current); };
  let dark = document.documentElement.classList.contains('dark');
  const theme = new MutationObserver(() => {
    const next = document.documentElement.classList.contains('dark');
    if (next !== dark) { dark = next; rebuild(); }
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', rebuild);

  cleanup = () => {
    select.removeEventListener('change', onChange);
    visibility.disconnect();
    theme.disconnect();
    motion.removeEventListener('change', rebuild);
    controller.destroy();
  };
  apply();
}

function teardown() {
  chainCleanup?.();
  chainCleanup = null;
  cleanup?.();
  cleanup = null;
}

document.addEventListener('astro:page-load', init);
document.addEventListener('astro:before-swap', (event) => {
  teardown();
  event.newDocument.documentElement.dataset.presentation = current;
});
addEventListener('pagehide', teardown);
addEventListener('pageshow', (event) => { if (event.persisted) init(); });
