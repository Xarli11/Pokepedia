// Holographic chamber with elemental ambience: ONE scene. The chamber is the structure
// (rings, beam, scan); the types only furnish its volume. Same framing as the approved chamber.
import {
  AdditiveBlending, CanvasTexture, CylinderGeometry, DodecahedronGeometry, Group, InstancedMesh, Line, BufferGeometry, BufferAttribute,
  LineBasicMaterial, Mesh, MeshBasicMaterial, NormalBlending, Object3D, OctahedronGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector3,
} from 'three';
import { motifsOf, type Motif } from '../../motifs';
import type { TypeId } from '../../types';
import { rng } from '../anim';
import type { Frame, SceneFactory } from '../contracts';
import { framer } from '../framer';
import { contact, palette, shader, wash } from '../kit';
import { particles, type FlowId, type ShapeId } from '../particles';

const BASE = -1.62;
const PARTICLES: Partial<Record<Motif, { shape: ShapeId; flow: FlowId; count: number; size: number; speed: number }>> = {
  embers: { shape: 'ember', flow: 'rise', count: 54, size: 0.15, speed: 0.55 },
  bubbles: { shape: 'bubble', flow: 'bubble', count: 24, size: 0.12, speed: 0.45 },
  leaves: { shape: 'leaf', flow: 'rise', count: 20, size: 0.17, speed: 0.35 },
  motes: { shape: 'dot', flow: 'drift', count: 30, size: 0.09, speed: 0.35 },
  swarm: { shape: 'dot', flow: 'swarm', count: 36, size: 0.08, speed: 0.45 },
  sparkles: { shape: 'glint', flow: 'drift', count: 28, size: 0.17, speed: 0.4 },
  crystals: { shape: 'flake', flow: 'drift', count: 22, size: 0.14, speed: 0.3 },
};

function puff() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fill.addColorStop(0, 'rgba(255,255,255,.75)');
  fill.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

const factory: SceneFactory = (ctx) => {
  const { dark, types } = ctx.input;
  const A = palette(types[0], dark), B = palette(types[1] ?? types[0], dark);
  const glowA = dark ? A[2].clone().multiplyScalar(1.3) : A[0].clone();
  const glowB = dark ? B[2].clone().multiplyScalar(1.3) : B[0].clone();
  const root = new Group();
  const view = framer(ctx, 4.7, 4.7, new Vector3(0, 0.05, 0));
  const ticks: ((f: Frame) => void)[] = [];
  const back = wash(A[0], 2.8, dark, 0.55);
  back.position.z = -2.4;
  root.add(back);

  const line = (r: number, tube: number, color: typeof glowA, opacity: number, y: number, arc = Math.PI * 2) => {
    const m = new Mesh(new TorusGeometry(r, tube, 6, 96, arc), new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    root.add(m);
    return m;
  };
  line(1.75, 0.012, glowA, 0.9, BASE);
  const inner = line(1.45, 0.007, glowB, 0.65, BASE, Math.PI * 1.6);
  line(1.0, 0.005, glowA, 0.4, BASE);
  const beam = new Mesh(new CylinderGeometry(1.45, 1.75, 2.4, 48, 1, true), shader(/* glsl */ `
    uniform vec3 uColor;
    void main(){
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      float streak = 0.6 + 0.4*noise(vec2(vUv.x*80.0, uTime*0.5));
      gl_FragColor = vec4(uColor, (0.03 + rim*0.28)*(1.0 - vUv.y)*streak);
      #include <colorspace_fragment>
    }`, { uColor: dark ? A[2] : A[1] }, { additive: dark }));
  beam.position.y = BASE + 1.2;
  beam.renderOrder = 5;
  root.add(beam);
  const scan = line(1.5, 0.006, glowA, 0.8, 0);
  const shadow = contact(0.85, dark ? 0.4 : 0.2, dark);
  shadow.position.y = -1.6;
  root.add(shadow);

  const rand = rng(17);
  const o = new Object3D();
  const color = (t: TypeId) => { const C = palette(t, dark); return dark ? C[2] : C[0]; };

  const add = (motif: Motif, type: TypeId, strength: number) => {
    const C = palette(type, dark), c = color(type);
    const flat = (opacity: number) => new MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false, blending: dark ? AdditiveBlending : NormalBlending });
    const p = PARTICLES[motif];
    if (p) {
      const s = particles({ count: p.count * strength, flow: p.flow, shape: p.shape, colors: [C[1], C[2]], size: p.size, speed: p.speed, radius: 1.6, inner: 0.95, height: 2.8, dark, seed: type.length + 3 });
      s.points.position.y = -0.2;
      root.add(s.points);
      ticks.push((f) => s.update(f.dt, f.intensity));
    }
    if (motif === 'arcs') {
      // Three short bolts that jump between the base ring and the chamber wall, a few times a second.
      const bolts = Array.from({ length: Math.max(2, Math.round(4 * strength)) }, (_, i) => {
        const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(9 * 3), 3));
        const bolt = new Line(geometry, new LineBasicMaterial({ color: c, transparent: true, depthWrite: false }));
        bolt.frustumCulled = false;
        root.add(bolt);
        return { bolt, geometry, i, step: -1 };
      });
      ticks.push((f) => {
        for (const b of bolts) {
          const t = f.t * 1.4 + b.i * 0.37, step = Math.floor(t);
          const phase = t - step;
          (b.bolt.material as LineBasicMaterial).opacity = phase < 0.6 ? 1 - phase / 0.6 : 0;
          if (step === b.step) continue;
          b.step = step;
          const random = rng(step * 31 + b.i * 7 + 1);
          const angle = random() * Math.PI * 2, from = BASE + random() * 1.7, length = 0.55 + random() * 0.5;
          const pos = b.geometry.attributes.position as BufferAttribute;
          for (let k = 0; k < 9; k++) {
            const u = k / 8, jitter = k && k < 8 ? 0.12 : 0;
            const r = 1.5 + (random() - 0.5) * jitter * 2;
            const a = angle + u * 0.35 + (random() - 0.5) * jitter;
            pos.setXYZ(k, Math.cos(a) * r, from + u * length + (random() - 0.5) * jitter, Math.sin(a) * r);
          }
          pos.needsUpdate = true;
        }
      });
    }
    if (motif === 'currents' || motif === 'helix' || motif === 'orbits') {
      const n = motif === 'orbits' ? 2 : 3;
      const rings = Array.from({ length: n }, (_, i) => {
        const m = new Mesh(new TorusGeometry(1.55 + (i % 2) * 0.12, motif === 'helix' ? 0.02 : 0.012, 5, 64, Math.PI * (motif === 'orbits' ? 1.7 : 0.75)), flat(0.6));
        const holder = new Group();
        holder.add(m);
        m.rotation.x = Math.PI / 2;
        root.add(holder);
        return { m, holder, i };
      });
      ticks.push((f) => {
        for (const r of rings) {
          const life = (f.t * (motif === 'helix' ? 0.16 : 0.12) + r.i / n) % 1;
          r.holder.position.y = motif === 'orbits' ? -0.2 + Math.sin(f.t * 0.5 + r.i * 3) * 0.25 : BASE + life * 2.8;
          r.holder.rotation.z = motif === 'orbits' ? (r.i ? -0.38 : 0.38) : motif === 'helix' ? 0.16 : 0.05;
          r.m.rotation.z = f.t * (motif === 'orbits' ? 0.45 : 0.9) * (r.i % 2 && motif !== 'helix' ? -1 : 1) + r.i * 2.1;
          (r.m.material as MeshBasicMaterial).opacity = (motif === 'orbits' ? 0.5 : Math.sin(life * Math.PI) * 0.75) * strength;
        }
      });
    }
    if (motif === 'ripples' || motif === 'pulses') {
      const fast = motif === 'pulses';
      const rings = [0, 1, 2].map((i) => ({ m: line(1, fast ? 0.016 : 0.009, glowA.clone().copy(c), 0, BASE + 0.02), i }));
      ticks.push((f) => {
        for (const r of rings) {
          const life = (f.t * (fast ? 0.6 : 0.3) + (fast ? r.i * 0.11 : r.i / 3)) % 1;
          r.m.scale.setScalar(0.45 + life * (fast ? 1.35 : 1.45));
          r.m.position.y = BASE + 0.02 + (fast ? life * 0.5 : 0);
          (r.m.material as MeshBasicMaterial).opacity = (1 - life) ** 1.6 * 0.9 * strength;
        }
      });
    }
    if (motif === 'mist') {
      const map = puff();
      const puffs = Array.from({ length: Math.round(9 * strength) }, (_, i) => {
        const s = new Sprite(new SpriteMaterial({ map, color: C[i % 2], transparent: true, depthWrite: false, opacity: 0 }));
        root.add(s);
        return { s, a: (i / 9) * Math.PI * 2, r: 0.9 + rand() * 0.6, y: BASE + 0.1 + rand() * 0.6, size: 0.9 + rand() * 0.7 };
      });
      ticks.push((f) => {
        for (const [i, p] of puffs.entries()) {
          const a = p.a + f.t * (i % 2 ? 0.11 : -0.08);
          p.s.position.set(Math.cos(a) * p.r, p.y + Math.sin(f.t * 0.5 + i) * 0.12, Math.sin(a) * p.r);
          p.s.scale.set(p.size * 1.4, p.size * 0.8, 1);
          p.s.material.opacity = (dark ? 0.55 : 0.3) * (0.7 + 0.3 * Math.sin(f.t * 0.8 + i * 1.7));
        }
      });
    }
    if (motif === 'rocks' || motif === 'plates' || motif === 'crystals') {
      const n = Math.max(3, Math.round((motif === 'crystals' ? 7 : 12) * strength));
      const geometry = motif === 'crystals' ? new OctahedronGeometry(1, 0) : motif === 'rocks' ? new DodecahedronGeometry(1, 0) : new CylinderGeometry(1, 1, 0.22, 6);
      const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ color: motif === 'rocks' ? C[0] : c, transparent: true, opacity: motif === 'crystals' ? 0.7 : 0.85 }), n);
      const edges = new InstancedMesh(geometry, new MeshBasicMaterial({ color: C[2], wireframe: true, transparent: true, opacity: 0.7, depthWrite: false }), n);
      mesh.frustumCulled = edges.frustumCulled = false;
      root.add(mesh, edges);
      const bits = Array.from({ length: n }, (_, i) => ({ a: (i / n) * Math.PI * 2 + rand(), r: 1.35 + rand() * 0.35, y: motif === 'rocks' ? BASE + 0.12 + rand() * 0.45 : BASE + 0.4 + rand() * 2.2, s: (motif === 'plates' ? 0.09 : 0.05) + rand() * 0.06 }));
      ticks.push((f) => {
        bits.forEach((b, i) => {
          const a = b.a + f.t * (motif === 'rocks' ? 0.16 : 0.09);
          o.position.set(Math.cos(a) * b.r, b.y + Math.sin(f.t * 0.8 + i) * 0.08, Math.sin(a) * b.r);
          o.rotation.set(motif === 'plates' ? Math.PI / 2 : f.t * 0.4 + i, motif === 'plates' ? 0 : f.t * 0.3, motif === 'plates' ? f.t * 0.5 + i : 0);
          o.scale.set(b.s, motif === 'crystals' ? b.s * 1.9 : b.s, b.s);
          o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
          edges.setMatrixAt(i, o.matrix);
        });
        mesh.instanceMatrix.needsUpdate = edges.instanceMatrix.needsUpdate = true;
      });
    }
  };
  for (const { motif, type, strength } of motifsOf(types)) add(motif, type, strength);

  ticks.push((f) => {
    const s = Math.sin(f.t * 0.6);
    scan.position.y = -0.1 + s * 1.45;
    (scan.material as MeshBasicMaterial).opacity = (0.25 + 0.45 * (1 - Math.abs(s))) * f.intensity;
    inner.rotation.z = f.t * 0.25;
    (beam.material as import('three').ShaderMaterial).uniforms.uTime.value = f.t;
  });

  return {
    root,
    resize: view.resize,
    update(f) {
      for (const tick of ticks) tick(f);
      view.update(f, 0.4);
      ctx.camera.position.y += 0.85;
      ctx.camera.lookAt(0, -0.02, 0);
    },
  };
};
export default factory;
