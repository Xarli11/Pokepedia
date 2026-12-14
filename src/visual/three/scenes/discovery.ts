// Random discovery: the ball opens, projects and scans the Pokémon into place.
import {
  Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, TorusGeometry,
} from 'three';
import { ease, lerp, span } from '../anim';
import type { SceneFactory } from '../contracts';
import { framer } from '../framer';
import { art, palette, set, shader, timeline, wash } from '../kit';
import { pokeball } from '../pokeball';

const factory: SceneFactory = (ctx) => {
  const { dark, id, types } = ctx.input;
  const root = new Group();
  const view = framer(ctx, 4.4, 4.7);
  const A = palette(types[0], dark);
  const holo = new Color(dark ? '#5eead4' : '#0f766e');
  const back = wash(A[0], 2.9, dark, 1.1);
  back.position.z = -2;
  root.add(back);

  const ticks: ((t: number) => void)[] = [];
  const lead = 0.8;
  const main = art(ctx, id, 3.1);
  set(main.material, { uAlpha: 0 });
  root.add(main.group);

  const seq = timeline(ctx, 4.6 + lead, [[0.2, 'projection'], [1.0, 'scan'], [2.8, 'materialise']]);
  const deck = new Mesh(new PlaneGeometry(4, 4), shader(/* glsl */ `
    uniform vec3 uColor; uniform float uPower;
    void main(){
      vec2 p = (vUv - 0.5)*2.0; float r = length(p); float a = atan(p.y, p.x);
      float rings = smoothstep(0.02, 0.0, abs(r - 0.92)) + smoothstep(0.012, 0.0, abs(r - 0.7)) + smoothstep(0.012, 0.0, abs(r - 0.34));
      float ticks = step(0.6, fract(a*19.0 + uTime*0.8))*smoothstep(0.03, 0.0, abs(r - 0.82));
      vec2 h = p*7.0; vec2 s = vec2(1.0, 1.732); vec2 h1 = mod(h, s) - s*0.5, h2 = mod(h - s*0.5, s) - s*0.5;
      vec2 g = abs(dot(h1,h1) < dot(h2,h2) ? h1 : h2);
      float hex = smoothstep(0.07, 0.0, abs(max(g.x, dot(g, vec2(0.5, 0.866))) - 0.46))*step(r, 0.68);
      float wave = exp(-abs(r - fract(uTime*0.7))*16.0)*step(r, 0.95);
      float v = rings + ticks + hex*(0.25 + wave) + smoothstep(0.95, 0.0, r)*0.18*uPower;
      if (v*uPower < 0.02) discard;
      gl_FragColor = vec4(uColor, clamp(v*uPower, 0.0, 1.0));
      #include <colorspace_fragment>
    }`, { uColor: holo.clone().multiplyScalar(dark ? 1.7 : 1), uPower: 1 }));
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = -1.7;
  const beam = new Mesh(new CylinderGeometry(1.75, 1.35, 3.4, 64, 1, true), shader(/* glsl */ `
    uniform vec3 uColor; uniform float uPower;
    void main(){
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
      float streak = 0.55 + 0.45*noise(vec2(vUv.x*90.0, uTime*1.4));
      float a = (0.05 + f*0.5)*(1.0 - vUv.y)*streak*uPower;
      gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
    }`, { uColor: holo, uPower: 1 }, { additive: dark }));
  beam.position.y = 0;
  beam.renderOrder = 5;
  const rim = new Mesh(new TorusGeometry(1.86, 0.05, 10, 96), new MeshBasicMaterial({ color: holo.clone().multiplyScalar(dark ? 2 : 1) }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -1.7;
  const scanner = new Mesh(new TorusGeometry(1.7, 0.022, 8, 96), new MeshBasicMaterial({ color: holo.clone().multiplyScalar(dark ? 2.6 : 1), transparent: true }));
  scanner.rotation.x = Math.PI / 2;
  const ghosts = [1, 2, 3, 4].map((i) => {
    const g = art(ctx, id, 3.1);
    g.material.uniforms.uTint.value.copy(holo);
    set(g.material, { uHolo: 1, uAlpha: 0 });
    g.mesh.renderOrder = 2;
    root.add(g.group);
    return { g, z: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.55 };
  });
  const real = art(ctx, id, 3.1);
  real.material.uniforms.uTint.value.copy(holo);
  set(real.material, { uReveal: -0.1 });
  real.group.position.z = 0.02;
  main.material.uniforms.uTint.value.copy(holo);
  root.add(deck, beam, rim, scanner, real.group);
  ticks.push((t) => {
    const rise = span(t, 0.9, 1.8);
    const solid = span(t, 2.8, 1.3);
    // Very short interference bursts, never continuous.
    const glitch = Math.max(0, 1 - Math.abs(t - 1.9) / 0.12) + Math.max(0, 1 - Math.abs(t - 2.85) / 0.1);
    set(main.material, { uAlpha: span(t, 0.8, 0.3) * (1 - span(t, 3.9, 0.4)), uHolo: 1, uReveal: lerp(-0.02, 1.15, rise), uGlitch: glitch });
    set(real.material, { uAlpha: 1, uReveal: solid <= 0 ? -0.1 : lerp(0, 1.15, solid), uGlitch: glitch * 0.5 });
    set(main.material, { uFrom: solid > 0 ? solid * 1.1 : -1 });
    for (const { g, z } of ghosts) {
      const k = span(t, 0.2, 1.7);
      set(g.material, { uAlpha: 0.2 * span(t, 0.2, 0.5) * (1 - span(t, 1.7, 0.6)) });
      g.group.position.z = z * (1 - ease.inOut(k)) * 2.2;
    }
    const h = solid > 0 && solid < 1 ? solid : rise;
    scanner.position.y = lerp(-1.55, 1.55, t < 4.2 ? h : (Math.sin(t * 0.7) + 1) / 2);
    (scanner.material as MeshBasicMaterial).opacity = t < 4.2 ? span(t, 0.7, 0.3) : 0.35;
    const power = 0.55 + 0.45 * span(t, 0, 0.8) - 0.3 * span(t, 4, 1);
    set(deck.material as ShaderMaterial, { uPower: power });
    set(beam.material as ShaderMaterial, { uPower: span(t, 0.1, 0.6) * (1 - 0.7 * span(t, 4, 0.8)) });
    for (const m of [deck, beam]) (m.material as ShaderMaterial).uniforms.uTime.value = t;
  });
  
  const ball = pokeball(ctx, 1.15);
  ball.group.position.set(0, -1.72, 0.5);
  ball.group.scale.setScalar(0.34);
  root.add(ball.group);

  return {
    root,
    resize: view.resize,
    update(f) {
      const raw = seq.at(f.t);
      const t = Math.max(0, raw - lead);
      // open, project, close: the ball is where the Pokémon comes from
      const open = Math.min(span(raw, 0.2, 0.45), 1 - span(raw, lead + 1.9, 0.7));
      ball.lid.rotation.x = -open * 1.15;
      ball.core.opacity = open * f.intensity;
      for (const tick of ticks) tick(t);
      main.group.position.y = Math.sin(f.t * 1.1) * 0.04 * span(t, 4, 1);
      view.update(f, 0.45);
    },
    action(name) { seq.action(name); },
  };
};
export default factory;
