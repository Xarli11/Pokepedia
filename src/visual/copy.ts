// Interface text of the visual experiences. Kept apart from uiTranslations so the
// lazily loaded dialog doesn't pull that whole table into the browser.
import type { Presentation } from './preferences';

export type Lang = 'es' | 'en';
export const toLang = (lang: string | undefined): Lang => (lang === 'en' ? 'en' : 'es');

export const PRESENTATION_COPY: Record<Lang, { label: string; unavailable: string; options: Record<Presentation, string> }> = {
  es: {
    label: 'Presentación',
    unavailable: 'Este dispositivo no puede mostrar la versión 3D; se muestra la cámara elemental.',
    options: { original: 'Original', elemental: 'Cámara elemental', portal: 'Portal elemental', holographic: 'Cámara holográfica', 'holo-elemental': 'Cámara holográfica elemental' },
  },
  en: {
    label: 'Presentation',
    unavailable: 'This device cannot show the 3D version; the elemental chamber is shown instead.',
    options: { original: 'Original', elemental: 'Elemental chamber', portal: 'Elemental portal', holographic: 'Holographic chamber', 'holo-elemental': 'Elemental holographic chamber' },
  },
};

export const DISCOVERY_COPY = {
  es: {
    title: 'Descubrir un Pokémon al azar',
    searchAction: 'Descubrir un Pokémon al azar',
    close: 'Cerrar',
    loading: 'Buscando un Pokémon…',
    failed: 'No se pudo cargar un Pokémon.',
    skip: 'Saltar animación',
    open: 'Ver ficha',
    replay: 'Repetir',
    next: 'Otro Pokémon',
  },
  en: {
    title: 'Discover a random Pokémon',
    searchAction: 'Discover a random Pokémon',
    close: 'Close',
    loading: 'Looking for a Pokémon…',
    failed: 'Could not load a Pokémon.',
    skip: 'Skip animation',
    open: 'View page',
    replay: 'Replay',
    next: 'Another Pokémon',
  },
} as const;
