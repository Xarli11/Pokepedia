import { Vector3 } from 'three';
import type { Frame, SceneContext } from './contracts';

/** Keeps a width×height area framed whatever the canvas aspect is. */
export function framer(ctx: SceneContext, width: number, height: number, target = new Vector3()) {
  let distance = 8;
  return {
    resize(aspect: number) {
      const t = Math.tan((ctx.camera.fov * Math.PI) / 360);
      distance = Math.max(height / (2 * t), width / (2 * t * aspect));
    },
    /** camera drifts slightly with the pointer */
    update(f: Frame, parallax = 0.35) {
      ctx.camera.position.set(target.x + f.cursor.x * parallax, target.y + f.cursor.y * parallax * 0.6, target.z + distance);
      ctx.camera.lookAt(target);
    },
  };
}
