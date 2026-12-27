// Shared building blocks of the scenes: themed palettes, the artwork plane, flowing
// ribbons, backdrops and a replayable timeline.
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial,
  NormalBlending, AdditiveBlending, PlaneGeometry, ShaderMaterial, Sphere, Vector3,
} from 'three';
import type { TypeId } from '../types';
import type { SceneContext } from './contracts';
import { themed } from './elements';
import { NOISE } from './shaders';
import { radialTexture } from './textures';

export type Palette = [Color, Color, Color];
/** [deep, bright, accent] as linear colours for shaders. */
export const palette = (type: TypeId, dark: boolean): Palette => themed(type, dark).map((c) => new Color(c)) as Palette;

const VERT = /* glsl */ `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ vUv = uv; vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }`;

/** ShaderMaterial with noise helpers. Uniform uTime is always present. */
export function shader(fragment: string, uniforms: Record<string, unknown> = {}, o: { vertex?: string; additive?: boolean; depthWrite?: boolean; defines?: Record<string, number> } = {}) {
  return new ShaderMaterial({
    uniforms: Object.fromEntries(Object.entries({ uTime: 0, ...uniforms }).map(([k, v]) => [k, { value: v }])),
    vertexShader: o.vertex ?? VERT,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vP;\n${NOISE}\n${fragment}`,
    transparent: true, depthWrite: o.depthWrite ?? false, side: DoubleSide,
    blending: o.additive ? AdditiveBlending : NormalBlending,
    ...(o.defines ? { defines: o.defines } : {}),
  });
}
export const set = (m: ShaderMaterial, values: Record<string, number>) => { for (const [k, v] of Object.entries(values)) m.uniforms[k].value = v; };

/* ------------------------------------------------------------------ artwork */

export interface Art {
  group: Group;
  mesh: Mesh;
  material: ShaderMaterial;
}

/**
 * The official artwork as a flat, undeformed plane with reveal controls:
 * uReveal (bottom-up), uSil (silhouette), uHolo (hologram), uDissolve, uGlitch.
 */
export function art(ctx: SceneContext, id: number, size: number): Art {
  const material = shader(/* glsl */ `
    uniform sampler2D map; uniform float uFrom, uAlpha, uReveal, uSil, uHolo, uDissolve, uGlitch; uniform vec3 uTint;
    float luma(vec2 uv){ vec4 c = texture2D(map, uv); return dot(c.rgb, vec3(0.3,0.6,0.1))*c.a + c.a*0.5; }
    void main(){
      vec2 uv = vUv;
      float row = floor(uv.y*34.0);
      uv.x += step(1.0 - uGlitch*0.4, hash(vec2(row, floor(uTime*18.0))))*(hash(vec2(row, 3.0)) - 0.5)*0.14*uGlitch;
      if (uv.y > uReveal || uv.y < uFrom) discard;
      vec4 c = texture2D(map, uv);
      float n = fbm(uv*7.0);
      float cut = uDissolve*1.1 - 0.05;
      if (uDissolve > 0.001 && n < cut) discard;
      float burn = uDissolve > 0.001 ? smoothstep(0.07, 0.0, n - cut) : 0.0;
      float edge = uReveal < 1.05 ? smoothstep(0.035, 0.0, uReveal - uv.y) : 0.0;
      vec3 rgb = c.rgb;
      if (uHolo > 0.001) {
        float e = 1.0/360.0;
        float g = abs(luma(uv + vec2(e,0.0)) - luma(uv - vec2(e,0.0))) + abs(luma(uv + vec2(0.0,e)) - luma(uv - vec2(0.0,e)));
        float scan = 0.55 + 0.45*step(0.45, fract(uv.y*90.0 - uTime*2.0));
        vec3 holo = uTint*(0.25 + dot(c.rgb, vec3(0.3,0.6,0.1))*0.7)*scan + vec3(1.0)*smoothstep(0.08, 0.35, g)*0.9;
        rgb = mix(rgb, holo, uHolo);
      }
      rgb = mix(rgb, uTint, uSil);
      rgb += uTint*(edge*2.2 + burn*2.4);
      float a = c.a*uAlpha*mix(1.0, 0.82, uHolo);
      if (a < 0.02) discard;
      gl_FragColor = vec4(rgb, a);
      #include <colorspace_fragment>
    }`, { map: null, uFrom: -1, uAlpha: 1, uReveal: 1.2, uSil: 0, uHolo: 0, uDissolve: 0, uGlitch: 0, uTint: new Color('#6ee7b7') });
  const mesh = new Mesh(new PlaneGeometry(size, size), material);
  mesh.visible = false;
  mesh.renderOrder = 3;
  const group = new Group();
  group.add(mesh);
  void ctx.artwork(id).then((tx) => {
    material.uniforms.map.value = tx;
    mesh.visible = true;
    ctx.invalidate();
  }, () => {}); // the stage reports the failure

  return { group, mesh, material };
}

/* ------------------------------------------------------------------ ribbons */

/** Flat flowing band along a curve; uv.x runs along it. Rebuild with `set`. */
export function ribbon(points: number, width: (s: number) => number, a: Color, b: Color, dark: boolean, o: { speed?: number; dash?: number } = {}) {
  const g = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(points * 2 * 3), 3);
  const uv = new Float32Array(points * 2 * 2);
  const index: number[] = [];
  for (let i = 0; i < points; i++) {
    uv.set([i / (points - 1), 0, i / (points - 1), 1], i * 4);
    if (i < points - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  g.setAttribute('position', position);
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  g.boundingSphere = new Sphere(new Vector3(), 30);
  const material = shader(/* glsl */ `
    uniform vec3 uColor, uColor2; uniform float uSpeed, uDash, uAlpha, uGrow, uBoost;
    void main(){
      if (vUv.x > uGrow) discard;
      float across = 1.0 - abs(vUv.y - 0.5)*2.0;
      float flow = fbm(vec2(vUv.x*uDash - uTime*uSpeed, vUv.y*3.0));
      float core = pow(across, 5.0);
      float a = (pow(across, 1.4)*smoothstep(0.25, 0.75, flow)*1.2 + core*0.75)*smoothstep(0.0, 0.12, vUv.x)*smoothstep(1.0, 0.8, vUv.x)*uAlpha;
      if (a < 0.015) discard;
      gl_FragColor = vec4(mix(uColor, uColor2, clamp(flow*1.4 - 0.2 + core*0.4, 0.0, 1.0))*uBoost, min(a, 1.0));
      #include <colorspace_fragment>
    }`, { uColor: a, uColor2: b, uSpeed: o.speed ?? 1.4, uDash: o.dash ?? 7, uAlpha: 1, uGrow: 1.01, uBoost: dark ? 1.5 : 1 }, { additive: dark });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  const p = new Vector3(), q = new Vector3(), tangent = new Vector3(), side = new Vector3();
  const view = new Vector3(0, 0, 1);
  const shape = (curve: (s: number, out: Vector3) => unknown) => {
    for (let i = 0; i < points; i++) {
      const s = i / (points - 1);
      curve(s, p);
      curve(Math.min(1, s + 0.01), q);
      tangent.subVectors(q, p);
      if (tangent.lengthSq() < 1e-9) tangent.set(1, 0, 0);
      side.crossVectors(tangent.normalize(), view).normalize().multiplyScalar(width(s) / 2);
      position.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
      position.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
    }
    position.needsUpdate = true;
  };
  return { mesh, material, set: shape };
}

/* ------------------------------------------------------------------ small things */

/** Soft contact shadow lying on a floor. */
export function contact(radius: number, opacity: number, dark: boolean) {
  const m = new Mesh(new CircleGeometry(radius, 48), new MeshBasicMaterial({
    map: radialTexture('rgba(255,255,255,1)'), color: dark ? '#000000' : '#475569', transparent: true, depthWrite: false, opacity,
  }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Contained backdrop that gives luminous effects something to stand against on light pages. */
export function wash(color: Color, radius: number, dark: boolean, strength = 1) {
  const m = new Mesh(new CircleGeometry(radius, 64), shader(/* glsl */ `
    uniform vec3 uColor; uniform float uAlpha;
    void main(){
      float d = length(vUv - 0.5)*2.0;
      gl_FragColor = vec4(uColor, pow(max(0.0, 1.0 - d), 1.3)*uAlpha);
      #include <colorspace_fragment>
    }`, { uColor: dark ? color.clone().multiplyScalar(0.7) : pastel(color), uAlpha: (dark ? 0.22 : 0.26) * strength }));
  m.renderOrder = -2;
  return m;
}

/** Light theme: a tint of the same hue, never a grey or muddy shadow. */
function pastel(c: Color) {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.15), 0.7);
}

/* ------------------------------------------------------------------ sequences */

/** A replayable intro on scene time. Emits 'phase' { step, done } when the step changes. */
export function timeline(ctx: SceneContext, duration: number, marks: [number, string][] = []) {
  let now = 0, start = 0, last = '';
  return {
    at(t: number) {
      now = t;
      const local = t - start;
      let step = 'start';
      for (const [time, name] of marks) if (local >= time) step = name;
      if (local >= duration) step = 'done';
      if (step !== last) { last = step; ctx.emit('phase', { step, done: step === 'done' }); }
      return local;
    },
    action(name: string) {
      if (name === 'play') { start = now; last = ''; }
      if (name === 'skip') start = now - duration - 1;
    },
  };
}
