// The elemental chamber: a static SVG projector plus a handful of HTML shapes that
// only animate transform and opacity. Pure markup, rendered on the server.
import { motifsOf, type Motif } from './motifs';
import type { TypeId } from './types';

/** [left %, top %, size %, delay s] — kept to the sides so the artwork stays clear. */
type Spot = [number, number, number, number];
const RISING: Spot[] = [[17, 80, 3, 0], [80, 76, 2.4, 1.3], [28, 84, 2, 2.6], [71, 85, 3, 3.9], [11, 66, 2, 5.1], [87, 62, 2.6, 6.2]];
const SPOTS: Record<Motif, Spot[]> = {
  embers: RISING, bubbles: RISING, leaves: RISING, motes: RISING, sparkles: RISING, swarm: RISING,
  crystals: [[12, 34, 5, 0], [83, 46, 4, 1.8], [17, 66, 3.4, 3.1], [80, 22, 3, 4.4]],
  arcs: [[8, 56, 17, 0], [75, 40, 17, 1.1], [68, 70, 15, 2.3]],
  currents: [[10, 30, 80, 0], [16, 52, 68, 2.2], [8, 68, 84, 4.4]],
  orbits: [[9, 34, 82, 0], [14, 44, 72, 1.6]],
  helix: [[14, 58, 72, 0], [14, 58, 72, 1.7], [14, 58, 72, 3.4]],
  ripples: [[12, 77, 76, 0], [12, 77, 76, 1.5], [12, 77, 76, 3]],
  pulses: [[14, 77, 72, 0], [14, 77, 72, 0.5]],
  mist: [[4, 66, 46, 0], [50, 70, 46, 2.5], [24, 74, 52, 5]],
  rocks: [[10, 74, 6, 0], [82, 72, 5, 1.4], [22, 84, 4, 2.8], [72, 85, 4.6, 4.2]],
  plates: [[10, 40, 6, 0], [84, 56, 5, 1.7], [17, 72, 4, 3.4]],
};
const ARC = '<svg viewBox="0 0 40 60" fill="none"><path d="M22 2 9 24l12 3L8 58" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';

/**
 * Inner markup of the chamber. Only `types` (a closed list) and `colors` (the
 * site's own type palette) reach the string: no page or user data.
 */
export function chamberMarkup(types: TypeId[], colors: Record<string, string>): string {
  const [a, b = types[0]] = types;
  const A = colors[a], B = colors[b];
  const shapes = motifsOf(types).map(({ motif, type, strength }) => SPOTS[motif]
    .slice(0, strength < 1 ? Math.ceil(SPOTS[motif].length * 0.6) : undefined)
    .map(([x, y, s, delay]) => `<span class="m-${motif}" style="--c:${colors[type]};--o:${strength < 1 ? 0.75 : 1};left:${x}%;top:${y}%;width:${s}%;animation-delay:-${delay}s">${motif === 'arcs' ? ARC : ''}</span>`)
    .join('')).join('');
  return `<svg viewBox="0 0 400 400" fill="none"><defs><linearGradient id="visual-beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${A}" stop-opacity=".18"/><stop offset="1" stop-color="${A}" stop-opacity="0"/></linearGradient></defs><path d="M70 345 L100 90 H300 L330 345 Z" fill="url(#visual-beam)"/><ellipse cx="200" cy="345" rx="150" ry="26" stroke="${A}" stroke-width="1.6" opacity=".8"/><ellipse cx="200" cy="345" rx="122" ry="20" stroke="${B}" stroke-width="1" stroke-dasharray="60 40" opacity=".7"/><ellipse cx="200" cy="345" rx="82" ry="12" stroke="${A}" stroke-width="1" opacity=".4"/></svg><i style="--c:${A}"></i>${shapes}`;
}
