// Lazy chunk: one of the 3D presentations behind the page's real artwork.
import type { Presentation3D } from './preferences';
import type { Mounted } from './presentationController';
import { mountStage } from './three/stage';
import { effectTypes } from './types';

const SCENES = {
  portal: () => import('./three/scenes/portal'),
  holographic: () => import('./three/scenes/holographic'),
  'holo-elemental': () => import('./three/scenes/holoElemental'),
};

/** Canvas opacity per theme and particle density, as approved. */
const LOOK = {
  portal: { dark: 0.72, light: 0.6, density: 0.45 },
  chamber: { dark: 0.9, light: 0.85, density: 0.6 },
};

export async function mountPresentation(kind: Presentation3D, frame: HTMLElement, o: { onError: () => void; still: boolean }): Promise<Mounted> {
  const { default: factory } = await SCENES[kind]();
  const look = LOOK[kind === 'portal' ? 'portal' : 'chamber'];
  const dark = document.documentElement.classList.contains('dark');
  const host = document.createElement('div');
  host.className = kind === 'portal' ? 'visual-layer visual-portal' : 'visual-layer';
  host.setAttribute('aria-hidden', 'true');
  // The visitor may have left the page while the chunk was loading.
  if (!frame.isConnected) return { dispose: () => {} };
  frame.prepend(host);
  try {
    const stage = mountStage(host, {
      factory,
      input: { id: 0, types: effectTypes((frame.dataset.types ?? '').split(',')), dark },
      density: look.density,
      presence: dark ? look.dark : look.light,
      pointerTarget: frame,
      still: o.still,
      onError: o.onError,
    });
    return { dispose: () => { stage.dispose(); host.remove(); } };
  } catch (error) {
    host.remove();
    throw error;
  }
}
