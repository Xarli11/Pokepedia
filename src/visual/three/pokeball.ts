import {
  BackSide, CircleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry, type Material,
} from 'three';
import type { SceneContext } from './contracts';
import { color, surface } from './materials';

export interface Ball {
  group: Group;
  /** hinge at the back: rotation.x < 0 opens it */
  lid: Group;
  core: MeshBasicMaterial;
}

export function pokeball(ctx: SceneContext, r = 1.2): Ball {
  const env = ctx.environment();
  const seg = 64;

  const shell = (c: string, o: { metalness?: number; roughness?: number; clearcoat?: number } = {}) =>
    surface({ color: c, envMap: env, roughness: o.roughness ?? 0.16, metalness: o.metalness ?? 0.25, clearcoat: o.clearcoat ?? 1 });
  const palette = { top: '#dc1f26', bottom: '#f4f4f2', band: '#111317', button: '#fbfbfb' };

  const gap = 0.045;
  const top = shell(palette.top);
  const bottom = shell(palette.bottom, { metalness: 0.05 });
  const band = shell(palette.band, { roughness: 0.4, clearcoat: 0.3 });
  const inner = new MeshBasicMaterial({ color: '#141821', side: BackSide });

  const half = (upper: boolean) => {
    const g = new Group();
    const start = upper ? 0 : Math.PI / 2 + gap;
    const length = Math.PI / 2 - gap;
    g.add(new Mesh(new SphereGeometry(r, seg, seg / 2, 0, Math.PI * 2, start, length), upper ? top : bottom));
    g.add(new Mesh(new SphereGeometry(r * 0.965, 32, 16, 0, Math.PI * 2, start, length), inner));
    const h = r * gap * 1.6;
    const strip = new Mesh(new CylinderGeometry(r * 0.999, r * 0.999, h, seg, 1, true), band);
    strip.position.y = (upper ? 1 : -1) * h * 0.5;
    const lip = new Mesh(new TorusGeometry(r * 0.985, r * 0.018, 8, seg), band);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = (upper ? 1 : -1) * 0.012;
    g.add(strip, lip);
    return g;
  };

  const group = new Group();
  const base = half(false);
  const lid = new Group();
  const upper = half(true);
  lid.position.z = -r;
  upper.position.z = r;
  lid.add(upper);

  const disc = new Mesh(new CircleGeometry(r * 0.94, 48), new MeshBasicMaterial({ color: '#1b212d', side: DoubleSide }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = -0.06;
  base.add(disc);
  const core = new MeshBasicMaterial({ color: color('#d1fae5', 3), transparent: true, opacity: 0, depthWrite: false });
  const light = new Mesh(new CircleGeometry(r * 0.7, 48), core);
  light.rotation.x = -Math.PI / 2;
  light.position.y = -0.045;
  base.add(light);

  const puck = (radius: number, depth: number, z: number, material: Material) => {
    const m = new Mesh(new CylinderGeometry(r * radius, r * radius * 1.04, r * depth, 48), material);
    m.rotation.x = Math.PI / 2;
    m.position.z = r * z;
    base.add(m);
    return m;
  };
  puck(0.29, 0.1, 0.97, band);
  puck(0.2, 0.08, 1.03, shell(palette.button, { metalness: 0.05 }));
  puck(0.11, 0.06, 1.08, surface({ color: '#ffffff', envMap: env, emissive: '#ffffff', emissiveIntensity: 0.02, roughness: 0.2, metalness: 0.1 }));

  group.add(base, lid);
  return { group, lid, core };
}
