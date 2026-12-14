// Elemental portal: two streams arrive from opposite corners and wind around a shared ring.
import { Group, Mesh, MeshBasicMaterial, TorusGeometry, Vector3 } from 'three';
import type { TypeId } from '../../types';
import { ease, span } from '../anim';
import type { Frame, SceneFactory } from '../contracts';
import { elementParticles } from '../elements';
import { framer } from '../framer';
import { palette, ribbon, wash } from '../kit';
import { phenomenon } from '../phenomenon';

/** Each type moves its own way; streams of two types keep their own gait. */
function gait(type: TypeId, s: number, t: number, k: number, out: Vector3) {
  switch (type) {
    case 'electric': { const n = Math.floor(t * 12 + k); out.set(Math.sin(s * 47 + n * 2.1), Math.sin(s * 31 + n * 3.7), 0).multiplyScalar(0.11); break; }
    case 'fire': out.set(Math.sin(s * 14 - t * 6 + k), Math.abs(Math.sin(s * 9 - t * 4 + k)) * 1.6, 0).multiplyScalar(0.11 * s); break;
    case 'water': case 'ice': out.set(Math.sin(s * 9 - t * 2 + k), Math.cos(s * 9 - t * 2 + k), 0).multiplyScalar(0.13); break;
    case 'ghost': case 'poison': case 'fairy': out.set(Math.sin(t * 0.9 + s * 5 + k * 2), Math.cos(t * 0.7 + s * 6 + k), Math.sin(t + k)).multiplyScalar(0.2 * s); break;
    case 'ground': case 'rock': case 'steel': out.set(Math.round(Math.sin(s * 16 - t + k) * 2) / 2, Math.round(Math.cos(s * 12 - t + k) * 2) / 2, 0).multiplyScalar(0.12); break;
    case 'psychic': case 'dragon': out.set(Math.cos(s * 18 - t * 3 + k * 3), Math.sin(s * 18 - t * 3 + k * 3), Math.sin(s * 18 - t * 3 + k * 3)).multiplyScalar(0.17); break;
    default: out.set(Math.sin(s * 6 - t * 1.6 + k), Math.cos(s * 4 - t + k), 0).multiplyScalar(0.07);
  }
  return out;
}

const factory: SceneFactory = (ctx) => {
  const { dark, types } = ctx.input;
  const [a, b = types[0]] = types;
  const A = palette(a, dark), B = palette(b, dark);
  const root = new Group();
  const view = framer(ctx, 4.8, 4.8);
  const ticks: ((f: Frame) => void)[] = [];
  const back = wash(A[0], 3.1, dark, 1.1);
  back.position.z = -2.6;
  root.add(back);

  const fusion = phenomenon(types.length > 1 ? [a, b] : [a], 4.3, dark, { round: 0.55, alpha: 0.92 });
  fusion.mesh.position.z = -1.2;
  root.add(fusion.mesh);
  const sources = [new Vector3(-3.3, 2.1, -0.4), new Vector3(3.3, -1.9, -0.4)];
  const strands = 8;
  const wobble = new Vector3();
  const streams = sources.flatMap((from, side) => {
    const type = side ? b : a, C = side ? B : A;
    return Array.from({ length: strands }, (_, i) => {
      const band = ribbon(72, (s) => (0.3 - 0.2 * s) * (i === 0 ? 1.8 : 0.8), C[i ? 1 : 0], C[2], dark, { speed: 2.2, dash: 5 + i });
      band.mesh.position.z = -0.55;
      root.add(band.mesh);
      return { band, type, from, i, side };
    });
  });
  const node = new Mesh(new TorusGeometry(1.1, 0.014, 8, 128), new MeshBasicMaterial({ color: dark ? A[2].clone().lerp(B[2], 0.5).multiplyScalar(2.4) : A[0], transparent: true, depthWrite: false }));
  node.position.z = -0.9;
  root.add(node);
  const dust = elementParticles(ctx, types, { radius: 2.4, density: 0.3 });
  dust.group.position.z = -0.3;
  root.add(dust.group);
  ticks.push(dust.update);
  ticks.push((f) => {
    for (const s of streams) {
      s.band.set((u, out) => {
        // Both arrive on a shared ring and wind around each other there.
        const turn = u * 5.6 + f.t * 0.9 + (s.side ? Math.PI : 0);
        const ring = 1.45 + s.i * 0.05;
        const k = ease.inOut(span(u, 0.25, 0.6));
        const bend = Math.sin(u * Math.PI) * (s.side ? -1.1 : 1.1);
        out.set(s.from.x * (1 - u) + bend * 0.55, s.from.y * (1 - u) + bend, s.from.z * (1 - u));
        gait(s.type, u, f.t, s.i * 1.7, wobble);
        out.addScaledVector(wobble, 1 + s.i * 0.25);
        out.x += (Math.cos(turn) * ring - out.x) * k;
        out.y += (Math.sin(turn) * ring - out.y) * k;
        out.z += Math.sin(turn + s.i) * 0.3 * k;
      });
      s.band.material.uniforms.uTime.value = f.t;
      s.band.material.uniforms.uAlpha.value = Math.min(1, (s.i ? 0.7 : 1) * f.intensity);
    }
    fusion.update(f.dt, f.intensity);
    node.scale.setScalar(1 + ((f.t * 0.7) % 1) * 1.3);
    (node.material as MeshBasicMaterial).opacity = (1 - ((f.t * 0.7) % 1)) * 0.8;
  });
  
  return {
    root,
    resize: view.resize,
    update(f) {
      for (const tick of ticks) tick(f);
      view.update(f, 0.6);
    },
  };
};
export default factory;
