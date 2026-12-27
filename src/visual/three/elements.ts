// What each type looks like, and the particle cloud that one or two types produce.
import { Color, Group } from 'three';
import type { TypeId } from '../types';
import type { Frame, SceneContext } from './contracts';
import { particles, type FlowId, type ShapeId } from './particles';

interface ElementProfile {
  /** [deep, bright, accent] */
  palette: [string, string, string];
  particle: { shape: ShapeId; flow: FlowId; count: number; size: number; speed: number; spin?: number };
  /** As a second type: moves the first type's particles with its own flow. */
  carries?: boolean;
  /** As a second type: morphs the first type's particles into its own sprite. */
  transmutes?: boolean;
}

const ELEMENTS: Record<TypeId, ElementProfile> = {
  normal: { palette: ['#8f8e66', '#e7e5c4', '#c9c8a0'], particle: { shape: 'bubble', flow: 'burst', count: 60, size: 0.11, speed: 0.55 } },
  fire: { palette: ['#d9480f', '#ffb02e', '#ff5a1f'], transmutes: true, particle: { shape: 'ember', flow: 'rise', count: 220, size: 0.15, speed: 1.3 } },
  water: { palette: ['#1d4ed8', '#7dd3fc', '#38bdf8'], carries: true, particle: { shape: 'drop', flow: 'fall', count: 130, size: 0.14, speed: 1.2, spin: 0 } },
  grass: { palette: ['#2f8f2a', '#a3e635', '#65c73b'], particle: { shape: 'leaf', flow: 'drift', count: 70, size: 0.2, speed: 0.8 } },
  electric: { palette: ['#d97706', '#fde047', '#fff7b0'], carries: true, particle: { shape: 'spark', flow: 'jitter', count: 90, size: 0.22, speed: 1 } },
  ice: { palette: ['#3aa8b8', '#d9fbff', '#96d9d6'], transmutes: true, particle: { shape: 'flake', flow: 'fall', count: 150, size: 0.13, speed: 0.6 } },
  fighting: { palette: ['#9f1d1d', '#fb7a5c', '#e23b32'], carries: true, particle: { shape: 'streak', flow: 'burst', count: 110, size: 0.3, speed: 1, spin: 0 } },
  poison: { palette: ['#6b1f7a', '#d066d6', '#a3e635'], transmutes: true, particle: { shape: 'bubble', flow: 'bubble', count: 80, size: 0.19, speed: 0.8 } },
  ground: { palette: ['#8a5a22', '#f0d28a', '#c9973f'], carries: true, particle: { shape: 'pixel', flow: 'sweep', count: 260, size: 0.05, speed: 1.2 } },
  flying: { palette: ['#6d5bd0', '#dbeafe', '#a98ff3'], carries: true, particle: { shape: 'feather', flow: 'vortex', count: 45, size: 0.26, speed: 0.7 } },
  psychic: { palette: ['#be185d', '#f9a8d4', '#f95587'], carries: true, particle: { shape: 'bubble', flow: 'orbit', count: 90, size: 0.1, speed: 0.9 } },
  bug: { palette: ['#5b7c0b', '#d9f99d', '#a6b91a'], carries: true, particle: { shape: 'dot', flow: 'swarm', count: 90, size: 0.1, speed: 1 } },
  rock: { palette: ['#6e5f20', '#d6c36a', '#a8925a'], particle: { shape: 'shard', flow: 'drift', count: 60, size: 0.15, speed: 0.45 } },
  ghost: { palette: ['#3b2a63', '#b7a0e8', '#735797'], carries: true, particle: { shape: 'dot', flow: 'drift', count: 70, size: 0.3, speed: 0.6 } },
  dragon: { palette: ['#3b0fd1', '#a78bfa', '#22d3ee'], carries: true, particle: { shape: 'glint', flow: 'stream', count: 200, size: 0.15, speed: 1 } },
  dark: { palette: ['#1c1412', '#8b6a57', '#b91c5c'], carries: true, particle: { shape: 'dot', flow: 'sink', count: 170, size: 0.14, speed: 0.9 } },
  steel: { palette: ['#64748b', '#e2e8f0', '#b7b7ce'], transmutes: true, particle: { shape: 'shard', flow: 'orbit', count: 40, size: 0.11, speed: 0.4 } },
  fairy: { palette: ['#c2559a', '#ffd1ea', '#f7e08a'], transmutes: true, particle: { shape: 'glint', flow: 'drift', count: 120, size: 0.16, speed: 0.7 } },
};

/** Hand-tuned pairs. Everything else follows the generic rule below. */
const RECIPES: Record<string, { flow?: FlowId; into?: ShapeId }> = {
  'fire+flying': { flow: 'vortex' },
  'water+ice': { flow: 'fall', into: 'flake' },
  'dragon+ground': { flow: 'stream', into: 'pixel' },
  'fighting+steel': { flow: 'burst', into: 'shard' },
  'ghost+poison': { flow: 'drift', into: 'bubble' },
};

function recipeFor(a: TypeId, b: TypeId | undefined): { flow?: FlowId; into?: ShapeId } {
  if (!b) return {};
  const second = ELEMENTS[b];
  return RECIPES[`${a}+${b}`] ?? RECIPES[`${b}+${a}`] ?? {
    flow: second.carries ? second.particle.flow : undefined,
    into: second.transmutes ? second.particle.shape : undefined,
  };
}

/** Deeper shades keep the effect readable on white. */
export function themed(type: TypeId, dark: boolean): [string, string, string] {
  if (dark) return ELEMENTS[type].palette;
  return ELEMENTS[type].palette.map((c) => `#${new Color(c).multiplyScalar(0.72).getHexString()}`) as [string, string, string];
}

/** A second type is not a second colour: it can carry or reshape the first type's particles. */
export function elementParticles(ctx: SceneContext, types: TypeId[], o: { radius: number; density: number }) {
  const { dark } = ctx.input;
  const R = o.radius;
  const group = new Group();
  const systems: ReturnType<typeof particles>[] = [];
  const [a, b] = types;
  const recipe = recipeFor(a, b);
  const density = ctx.density * o.density;
  const emit = (profile: ElementProfile, colors: [string, string], count: number, flow: FlowId, into?: ShapeId, seed = 5) => {
    const s = particles({
      count: count * density, flow, shape: profile.particle.shape, into, colors,
      size: profile.particle.size, speed: profile.particle.speed, spin: profile.particle.spin ?? 1,
      radius: R * 1.2, inner: R * 0.72, height: R * 2.3, dark, seed,
    });
    systems.push(s);
    group.add(s.points);
  };
  const A = ELEMENTS[a];
  const pa = themed(a, dark);
  if (b) {
    const B = ELEMENTS[b];
    const pb = themed(b, dark);
    emit(A, [pa[1], recipe.into ? pb[1] : pa[2]], A.particle.count * 0.8, recipe.flow ?? A.particle.flow, recipe.into);
    emit(B, [pb[1], pb[2]], B.particle.count * 0.35, recipe.flow ?? B.particle.flow, undefined, 29);
  } else {
    emit(A, [pa[1], pa[2]], A.particle.count, A.particle.flow);
  }
  return { group, update: (f: Frame) => { for (const s of systems) s.update(f.dt, f.intensity); } };
}
