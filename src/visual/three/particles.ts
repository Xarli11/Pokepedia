// One GPU particle system for every scene. Motion ("flow") and sprite shape
// are independent parameters, which is what lets two types be composed: one
// type's particles can be carried by another type's flow, or morph into its
// sprite over their lifetime.
import {
  BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Sphere, Vector3, type ColorRepresentation,
} from 'three';
import { blending } from './materials';
import { rng } from './anim';

export const FLOW = {
  rise: 0, fall: 1, vortex: 2, drift: 3, orbit: 4, burst: 5, jitter: 6, swarm: 7, sink: 8, sweep: 9, stream: 10, bubble: 11,
} as const;
export type FlowId = keyof typeof FLOW;

export const SHAPE = {
  dot: 0, ember: 1, drop: 2, leaf: 3, spark: 4, flake: 5, bubble: 6, streak: 7, feather: 8, shard: 9, pixel: 10, glint: 11,
} as const;
export type ShapeId = keyof typeof SHAPE;

export interface ParticleOptions {
  count: number;
  flow: FlowId;
  shape: ShapeId;
  /** sprite it turns into near the end of its life */
  into?: ShapeId;
  colors: [ColorRepresentation, ColorRepresentation];
  size?: number;
  speed?: number;
  /** horizontal radius of the emission volume */
  radius?: number;
  inner?: number;
  height?: number;
  dark: boolean;
  opacity?: number;
  spin?: number;
  seed?: number;
}

const vertex = /* glsl */ `
attribute vec4 seed;
uniform float uTime, uSize, uSpeed, uRadius, uInner, uHeight, uPixel, uSpin;
uniform int uFlow;
uniform vec3 uPointer;
varying float vLife, vSeed, vAngle;

void main(){
  float life = fract(seed.w + uTime * uSpeed * (0.12 + 0.12*seed.x));
  float a = seed.x * 6.2831853;
  float r = mix(uInner, uRadius, sqrt(seed.y));
  float h = (seed.z - 0.5) * uHeight;
  float T = uTime * uSpeed;
  vec3 p = vec3(cos(a)*r, h, sin(a)*r*0.6);
  float fade = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.7, 1.0, life));
  vAngle = seed.z*6.28 + T*uSpin*(seed.y - 0.5)*3.0;

  if (uFlow == 0) {            // rise: heat lifts and wobbles
    p.y = -uHeight*0.5 + life*uHeight;
    p.x = p.x*(1.0 - life*0.45) + sin(T*2.0 + seed.w*20.0 + p.y*3.0)*0.12;
  } else if (uFlow == 1) {     // fall
    p.y = uHeight*0.5 - life*uHeight;
    p.x += sin(T + seed.w*30.0)*0.14;
  } else if (uFlow == 2) {     // vortex: air current spiralling upwards
    float ang = a + T*1.3 + life*5.0;
    float rr = r*(0.65 + 0.5*life);
    p = vec3(cos(ang)*rr, -uHeight*0.5 + life*uHeight, sin(ang)*rr*0.6);
    vAngle = -ang + 1.57;
  } else if (uFlow == 3) {     // drift: slow ethereal wandering
    p += vec3(sin(T*0.5 + seed.w*40.0), sin(T*0.37 + seed.x*40.0), cos(T*0.43 + seed.y*40.0))*0.28;
    fade *= 0.55 + 0.45*sin(T*1.5 + seed.z*30.0);
  } else if (uFlow == 4) {     // orbit: tilted rings
    float tilt = (floor(seed.z*3.0) - 1.0)*0.75;
    float ang = a + T*(0.5 + 0.5*seed.w);
    float rr = uInner + (uRadius - uInner)*(0.35 + 0.65*floor(seed.y*3.0)/2.0);
    p = vec3(cos(ang)*rr, sin(ang)*rr*sin(tilt)*0.8, sin(ang)*rr*cos(tilt)*0.6);
    fade = 0.5 + 0.5*seed.w;
    vAngle = ang;
  } else if (uFlow == 5) {     // burst: synchronised kinetic pulses
    float l = fract(uTime*uSpeed*0.55 + floor(seed.w*3.0)/3.0 + seed.x*0.06);
    float rr = uInner + l*l*(3.0 - 2.0*l)*(uRadius*1.25 - uInner);
    p = vec3(cos(a)*rr, sin(a)*rr*0.85, (seed.z - 0.5)*0.5);
    fade = smoothstep(0.0, 0.1, l)*(1.0 - smoothstep(0.55, 1.0, l));
    life = l; vAngle = -a;
  } else if (uFlow == 6) {     // jitter: electric snapping
    float k = floor(T*9.0 + seed.w*9.0);
    p = vec3(cos(a + k*2.4)*r, (fract(seed.z + k*0.618) - 0.5)*uHeight, sin(a + k*1.7)*r*0.6);
    fade = step(0.45, fract(seed.y*7.0 + k*0.37));
    vAngle = k;
  } else if (uFlow == 7) {     // swarm
    float ang = a + sin(T*1.7 + seed.y*20.0)*0.9 + T*0.5;
    p = vec3(cos(ang)*r, h*0.8 + sin(T*3.1 + seed.x*50.0)*0.18, sin(ang*2.0)*r*0.4);
    fade = 0.9; vAngle = ang + sin(T*14.0 + seed.w*9.0)*0.5;
  } else if (uFlow == 8) {     // sink: light being absorbed
    float ang = a - life*3.5 - T*0.2;
    float rr = mix(uRadius*1.2, uInner*0.3, life*life);
    p = vec3(cos(ang)*rr, sin(ang)*rr*0.75, (seed.z - 0.5)*0.6);
    vAngle = -ang;
  } else if (uFlow == 9) {     // sweep: low sand wind
    float x = fract(seed.x + T*(0.08 + 0.1*seed.y))*2.0 - 1.0;
    p = vec3(x*uRadius*1.2, -uHeight*0.5 + pow(seed.z, 2.2)*uHeight*0.7 + sin(x*6.0 + seed.w*9.0)*0.06, (seed.y - 0.5)*uRadius);
    fade = 1.0 - smoothstep(0.7, 1.0, abs(x));
    vAngle = 0.0;
  } else if (uFlow == 10) {    // stream: two intense helical currents
    float side = seed.y > 0.5 ? 1.0 : -1.0;
    float l = fract(seed.w + T*0.35);
    float ang = l*7.5 + T*0.8 + (side > 0.0 ? 0.0 : 3.14159);
    float rr = uInner + (uRadius - uInner)*(0.55 + 0.3*sin(l*3.14159)) + (seed.x - 0.5)*0.22;
    p = vec3(cos(ang)*rr, -uHeight*0.55 + l*uHeight*1.1 + (seed.z - 0.5)*0.15, sin(ang)*rr*0.6);
    fade = sin(l*3.14159); life = l; vAngle = -ang;
  } else {                     // bubble: slow rise, swelling, popping
    p.y = -uHeight*0.5 + life*uHeight*0.9;
    p.x += sin(T*1.3 + seed.w*25.0)*0.09;
    fade = smoothstep(0.0, 0.2, life)*(1.0 - smoothstep(0.9, 0.95, life));
  }

  vec3 away = p - uPointer;
  float d = length(away.xy);
  p.xy += normalize(away.xy + 0.0001) * max(0.0, 0.7 - d) * 0.45;

  vLife = life; vSeed = seed.x;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float grow = uFlow == 11 ? 0.5 + life : 1.0;
  gl_PointSize = uSize * grow * (0.5 + seed.y) * fade * uPixel / max(0.1, -mv.z);
}`;

const fragment = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uOpacity;
uniform int uShape, uInto;
varying float vLife, vSeed, vAngle;

float shape(int s, vec2 q){
  float d = length(q);
  if (s == 0) return smoothstep(0.5, 0.0, d);
  if (s == 1) return smoothstep(0.5, 0.05, d)*0.6 + smoothstep(0.18, 0.0, d);
  if (s == 2) { vec2 p = q; p.x *= 1.0 + smoothstep(-0.1, 0.45, p.y)*2.6; return smoothstep(0.34, 0.27, length(p - vec2(0.0, -0.05))) * (0.65 + 0.35*smoothstep(0.02, 0.16, length(q - vec2(0.1, -0.12)))); }
  if (s == 3) { float l = max(length(q - vec2(0.22, 0.0)), length(q + vec2(0.22, 0.0))); float v = smoothstep(0.47, 0.43, l); return v * (0.55 + 0.45*smoothstep(0.0, 0.035, abs(q.x))); }
  if (s == 4) return smoothstep(0.05, 0.0, abs(q.x*q.y)*9.0 - 0.01)*smoothstep(0.5, 0.1, d) + smoothstep(0.14, 0.0, d);
  if (s == 5) { float a = atan(q.y, q.x); float arm = abs(sin(a*3.0))*d; return max(smoothstep(0.045, 0.015, arm), smoothstep(0.03, 0.01, abs(d - 0.24)))*smoothstep(0.48, 0.4, d); }
  if (s == 6) return smoothstep(0.06, 0.0, abs(d - 0.38)) + smoothstep(0.38, 0.0, d)*0.18 + smoothstep(0.09, 0.02, length(q - vec2(-0.14, 0.15)));
  if (s == 7) return smoothstep(0.08, 0.0, abs(q.y))*smoothstep(0.5, 0.1, abs(q.x));
  if (s == 8) { vec2 p = vec2(q.x, q.y*3.2 - q.x*q.x*2.0); float v = smoothstep(0.46, 0.4, length(p)); return v*(0.5 + 0.5*smoothstep(0.0, 0.03, abs(q.y - q.x*q.x*0.6))) * (0.8 + 0.2*step(0.3, fract((q.x + abs(q.y))*12.0))); }
  if (s == 9) { float v = smoothstep(0.02, -0.02, abs(q.x)*2.1 + abs(q.y) - 0.45); return v*(q.x > 0.0 ? 1.0 : 0.6); }
  if (s == 10) return step(max(abs(q.x), abs(q.y)), 0.34);
  float c = smoothstep(0.035, 0.0, abs(q.x))*smoothstep(0.5, 0.0, abs(q.y)) + smoothstep(0.035, 0.0, abs(q.y))*smoothstep(0.5, 0.0, abs(q.x));
  return c + smoothstep(0.16, 0.0, d);
}

void main(){
  vec2 q = gl_PointCoord - 0.5; q.y = -q.y;
  float c = cos(vAngle), s = sin(vAngle);
  q = mat2(c, -s, s, c) * q;
  float v = shape(uShape, q);
  if (uInto >= 0) v = mix(v, shape(uInto, q), smoothstep(0.35, 0.65, vLife));
  if (v < 0.01) discard;
  gl_FragColor = vec4(mix(uColor, uColor2, clamp(vLife*0.8 + vSeed*0.35, 0.0, 1.0)), v*uOpacity);
  #include <colorspace_fragment>
}`;

export interface Particles {
  points: Points;
  update: (dt: number, intensity: number) => void;
  pointer: (p: Vector3 | null) => void;
  setPixelScale: (pixels: number) => void;
}

export function particles(o: ParticleOptions): Particles {
  const count = Math.max(1, Math.round(o.count));
  const rand = rng(o.seed ?? 7);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('seed', new BufferAttribute(Float32Array.from({ length: count * 4 }, rand), 4));
  geometry.boundingSphere = new Sphere(new Vector3(), 12);
  const boost = o.dark ? 1.5 : 0.95;
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: rand() * 40 },
      uSize: { value: o.size ?? 0.14 },
      uSpeed: { value: o.speed ?? 1 },
      uRadius: { value: o.radius ?? 1.8 },
      uInner: { value: o.inner ?? 0.2 },
      uHeight: { value: o.height ?? 3 },
      uPixel: { value: 600 },
      uSpin: { value: o.spin ?? 1 },
      uFlow: { value: FLOW[o.flow] },
      uShape: { value: SHAPE[o.shape] },
      uInto: { value: o.into ? SHAPE[o.into] : -1 },
      uColor: { value: new Color(o.colors[0]).multiplyScalar(boost) },
      uColor2: { value: new Color(o.colors[1]).multiplyScalar(boost) },
      uOpacity: { value: o.opacity ?? (o.dark ? 0.9 : 0.85) },
      uPointer: { value: new Vector3(99, 99, 99) },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: blending(o.dark),
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const base = material.uniforms.uOpacity.value as number;
  // Point size is in device pixels: track the real framebuffer height and FOV.
  points.onBeforeRender = (renderer, _s, camera) => {
    const target = renderer.getRenderTarget();
    const h = target ? target.height : renderer.domElement.height;
    material.uniforms.uPixel.value = h * camera.projectionMatrix.elements[5] * 0.5;
  };
  return {
    points,
    update(dt, intensity) {
      material.uniforms.uTime.value += dt;
      material.uniforms.uOpacity.value = Math.min(1, base * intensity);
      geometry.setDrawRange(0, Math.max(1, Math.round(count * Math.min(1, 0.35 + intensity * 0.65))));
    },
    pointer(p) { (material.uniforms.uPointer.value as Vector3).copy(p ?? new Vector3(99, 99, 99)); },
    setPixelScale(v) { material.uniforms.uPixel.value = v; },
  };
}
