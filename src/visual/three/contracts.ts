import type { Group, PerspectiveCamera, Texture, Vector2 } from 'three';
import type { TypeId } from '../types';

export interface SceneInput {
  /** Pokémon id, only needed by scenes that draw the artwork themselves */
  id: number;
  types: TypeId[];
  dark: boolean;
}

export interface Frame {
  /** seconds, already scaled by speed */
  dt: number;
  /** scene time since it was built */
  t: number;
  /** smoothed pointer in -1..1 */
  cursor: Vector2;
  intensity: number;
}

export interface SceneContext {
  input: SceneInput;
  /** particle count multiplier */
  density: number;
  camera: PerspectiveCamera;
  /** Loads once per scene; the texture is disposed with the scene. */
  artwork: (id: number) => Promise<Texture>;
  environment: () => Texture;
  /** Asks for a repaint while static (reduced motion). */
  invalidate: () => void;
  emit: (event: string, payload?: unknown) => void;
}

export interface SceneInstance {
  root: Group;
  update: (frame: Frame) => void;
  action?: (name: string) => void;
  resize?: (aspect: number) => void;
}

export type SceneFactory = (ctx: SceneContext) => SceneInstance;

