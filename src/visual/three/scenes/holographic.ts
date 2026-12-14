// Holographic chamber: the chamber is made of light: thin rings, a faint beam, one slow scan.
import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, TorusGeometry, Vector3 } from 'three';
import type { Frame, SceneFactory } from '../contracts';
import { framer } from '../framer';
import { contact, palette, shader, wash } from '../kit';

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
    const m = new Mesh(new TorusGeometry(r, tube, 6, 128, arc), new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    root.add(m);
    return m;
  };
  // projector base: three concentric hairlines
  line(1.75, 0.012, glowA, 0.9, -1.62);
  const inner = line(1.45, 0.007, glowB, 0.65, -1.62, Math.PI * 1.6);
  line(1.0, 0.005, glowA, 0.4, -1.62);

  const beam = new Mesh(new CylinderGeometry(1.45, 1.75, 2.4, 64, 1, true), shader(/* glsl */ `
    uniform vec3 uColor;
    void main(){
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      float streak = 0.6 + 0.4*noise(vec2(vUv.x*80.0, uTime*0.5));
      gl_FragColor = vec4(uColor, (0.03 + rim*0.28)*(1.0 - vUv.y)*streak);
      #include <colorspace_fragment>
    }`, { uColor: dark ? A[2] : A[1] }, { additive: dark }));
  beam.position.y = -1.62 + 1.2;
  beam.renderOrder = 5;
  root.add(beam);

  const scan = line(1.5, 0.006, glowA, 0.8, 0);
  const shadow = contact(0.85, dark ? 0.4 : 0.2, dark);
  shadow.position.y = -1.6;
  root.add(shadow);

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
