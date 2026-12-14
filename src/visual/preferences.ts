// The visitor's choice of Pokémon page presentation. Same conventions as
// utils/gameContextStorage.ts: one key, a bare id, and any storage problem or
// unknown value degrades to the default instead of throwing.

export const PRESENTATION_KEY = 'pokepedia_presentation';

/** Order is the order of the selector. */
export const PRESENTATIONS = ['original', 'elemental', 'portal', 'holographic', 'holo-elemental'] as const;
export type Presentation = (typeof PRESENTATIONS)[number];
export const DEFAULT_PRESENTATION: Presentation = 'elemental';

/** The ones that download Three.js. */
export type Presentation3D = Extract<Presentation, 'portal' | 'holographic' | 'holo-elemental'>;
export const is3D = (p: Presentation): p is Presentation3D => p === 'portal' || p === 'holographic' || p === 'holo-elemental';

export const isPresentation = (v: unknown): v is Presentation => (PRESENTATIONS as readonly unknown[]).includes(v);

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** `storage` is a getter: merely touching window.localStorage can throw. */
export function readPresentation(storage: () => StorageLike): Presentation {
  try {
    const raw = storage().getItem(PRESENTATION_KEY);
    return isPresentation(raw) ? raw : DEFAULT_PRESENTATION;
  } catch {
    return DEFAULT_PRESENTATION;
  }
}

export function writePresentation(storage: () => StorageLike, value: Presentation): void {
  try {
    storage().setItem(PRESENTATION_KEY, value);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}
