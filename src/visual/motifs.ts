// What each type contributes to the elemental chambers. Shared by the SVG/CSS chamber
// and the 3D holographic one so both say the same thing about a type.
import type { TypeId } from './types';

export type Motif =
  | 'embers' | 'bubbles' | 'leaves' | 'motes' | 'swarm' | 'sparkles' | 'crystals' | 'arcs' | 'currents'
  | 'orbits' | 'helix' | 'ripples' | 'pulses' | 'mist' | 'rocks' | 'plates';

export const MOTIFS: Record<TypeId, Motif[]> = {
  normal: ['motes'], fire: ['embers'], water: ['ripples', 'bubbles'], grass: ['leaves'], electric: ['arcs'], ice: ['crystals'],
  fighting: ['pulses'], poison: ['bubbles'], ground: ['rocks'], flying: ['currents'], psychic: ['orbits'], bug: ['swarm'],
  rock: ['rocks'], ghost: ['mist'], dragon: ['helix'], dark: ['mist'], steel: ['plates'], fairy: ['sparkles'],
};

/** The first type speaks fully; a second type adds only its main motif, quieter. */
export function motifsOf(types: TypeId[]) {
  const [a, b] = types;
  const out = MOTIFS[a].map((motif) => ({ motif, type: a, strength: 1 }));
  if (b) {
    const extra = MOTIFS[b].find((m) => !out.some((o) => o.motif === m));
    if (extra) out.push({ motif: extra, type: b, strength: 0.6 });
  }
  return out;
}
