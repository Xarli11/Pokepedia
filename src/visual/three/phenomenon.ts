// Eighteen living phenomena, one per type, in a single shader. Each has its own
// field function (not a recoloured copy). With a second type, B bends the space
// A is drawn in and A lights B, so a pair is a new figure and not a colour mix.
import { Mesh, PlaneGeometry, SRGBColorSpace } from 'three';
import { TYPE_IDS, type TypeId } from '../types';
import { palette, shader } from './kit';

const FIELDS = /* glsl */ `
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec2 vor(vec2 p, float t){
  vec2 n = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = vec2(hash(n + g), hash(n + g + 19.1));
    o = 0.5 + 0.4*sin(t + 6.2831*o);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
float line(float d, float w){ return smoothstep(w, 0.0, abs(d)); }

/* returns intensity; hot selects the brighter end of the ramp */
float field(int m, vec2 p, float t, out float hot){
  float r = length(p), a = atan(p.y, p.x), v = 0.0; hot = 0.0;
  if (m == 0) {            /* normal: balanced interference of even rings */
    float w = sin(r*24.0 - t*2.2) + sin(length(p - vec2(0.45, 0.0))*24.0 - t*2.2) + sin(length(p + vec2(0.45, 0.0))*24.0 - t*2.2);
    v = smoothstep(1.5, 2.8, abs(w))*0.8 + line(r - 0.62, 0.012); hot = v*0.6;
  } else if (m == 1) {     /* fire: rising plasma */
    vec2 q = vec2(p.x*2.4, p.y*1.7 - t*1.9);
    float w = fbm(q + fbm(q*1.6 + t*0.6)*1.6);
    float tongue = w*1.55 - length(p*vec2(1.25, 0.85) - vec2(0.0, -0.12))*0.9 - max(0.0, p.y)*0.25;
    v = smoothstep(0.02, 0.36, tongue); hot = smoothstep(0.25, 0.75, tongue);
  } else if (m == 2) {     /* water: suspended wave sheets and caustics */
    for (int i = 0; i < 5; i++) {
      float k = float(i);
      float y = (k - 2.0)*0.27 + sin(p.x*(3.0 + k*0.6) + t*(1.1 + k*0.22) + k)*0.085 + noise(vec2(p.x*3.0 - t, k))*0.07;
      float d = p.y - y;
      v += line(d, 0.016)*0.9 + smoothstep(0.17, 0.0, -d)*step(d, 0.0)*0.2;
      hot += line(d, 0.01);
    }
    v += pow(1.0 - abs(noise(p*5.0 + vec2(t*0.6, 0.0)) - noise(p*5.0 - vec2(0.0, t*0.5))), 14.0)*0.3;
  } else if (m == 3) {     /* grass: vines that grow and leaf out */
    float grow = 0.55 + 0.45*sin(t*0.45);
    for (int i = 0; i < 5; i++) {
      float k = float(i);
      float aa = a + k*1.2566 + sin(r*5.0 - t*0.7 + k)*0.55;
      float d = abs(sin(aa*0.5))*r;
      float reach = 0.35 + 0.6*grow;
      v += line(d, 0.02*(1.1 - r))*smoothstep(reach, reach - 0.18, r);
      for (int j = 1; j < 4; j++) {
        float rr = float(j)*0.23;
        vec2 c = rr*vec2(cos(-k*1.2566 - sin(rr*5.0 - t*0.7 + k)*0.55), sin(-k*1.2566 - sin(rr*5.0 - t*0.7 + k)*0.55));
        vec2 q = rot(k*1.2566 + float(j)*1.7)*(p - c);
        float leaf = smoothstep(0.012, 0.0, max(length(q - vec2(0.05, 0.05)), length(q - vec2(0.05, -0.05))) - 0.095);
        v += leaf*step(rr, reach - 0.1); hot += leaf*0.6;
      }
    }
  } else if (m == 4) {     /* electric: arcs snapping from the core */
    float k = floor(t*11.0);
    for (int i = 0; i < 7; i++) {
      float f = float(i);
      float a0 = hash(vec2(f, floor(t*3.0 + f*0.37)))*6.2831;
      vec2 q = rot(-a0)*p;
      float jag = (noise(vec2(q.x*9.0 + f*7.0, k)) - 0.5)*0.34 + (noise(vec2(q.x*27.0, k + f)) - 0.5)*0.1;
      float d = q.y - jag*smoothstep(0.0, 0.35, q.x);
      float len = 0.55 + 0.4*hash(vec2(f, k));
      float m2 = step(0.0, q.x)*smoothstep(len, len - 0.2, q.x)*step(0.3, hash(vec2(k, f*3.0)));
      v += (0.0042/(abs(d) + 0.0042))*m2*0.9; hot += line(d, 0.008)*m2;
    }
    v += exp(-r*11.0)*1.2;
  } else if (m == 5) {     /* ice: crystal lattice with growing frost */
    vec2 q = rot(t*0.06)*p;
    float sector = mod(atan(q.y, q.x) + 0.5236, 1.0472) - 0.5236;
    vec2 k = r*vec2(cos(sector), abs(sin(sector)));
    float arm = line(k.y, 0.014)*step(k.x, 0.82);
    for (int i = 1; i < 5; i++) {
      float x = float(i)*0.17;
      float d = abs(dot(k - vec2(x, 0.0), vec2(-0.866, 0.5)));
      arm += line(d, 0.009)*step(x, k.x)*step(k.x, x + 0.16*(1.0 - x*0.6));
    }
    vec2 c = vor(q*4.2, t*0.15);
    float facet = line(c.y - c.x, 0.035)*smoothstep(0.95, 0.4, r);
    v = arm + facet*0.45; hot = arm + pow(max(0.0, 1.0 - c.x), 6.0)*0.7;
  } else if (m == 6) {     /* fighting: synchronised impacts and speed lines */
    float beat = fract(t*0.9);
    for (int i = 0; i < 3; i++) {
      float b = fract(beat + float(i)*0.11);
      float rr = 0.1 + (1.0 - pow(1.0 - b, 3.0))*0.85;
      v += line(r - rr, 0.05*(1.0 - b) + 0.004)*(1.0 - b);
    }
    float spoke = step(0.72, hash(vec2(floor(a*22.0), floor(t*0.9))));
    v += spoke*line(fract(a*22.0) - 0.5, 0.22)*smoothstep(0.2, 0.55, r)*smoothstep(1.0, 0.6, r)*(1.0 - beat)*1.2;
    float core = smoothstep(0.2 + 0.08*(1.0 - beat), 0.0, r)*(1.0 - beat);
    v += core; hot = core + v*(1.0 - beat)*0.5;
  } else if (m == 7) {     /* poison: viscous metaballs that bubble */
    float s = 0.0;
    for (int i = 0; i < 9; i++) {
      float f = float(i);
      float life = fract(t*(0.11 + 0.03*hash(vec2(f, 1.0))) + hash(vec2(f, 2.0)));
      vec2 c = vec2((hash(vec2(f, 3.0)) - 0.5)*1.25 + sin(t + f)*0.07, -0.85 + life*1.65);
      float rad = (0.07 + 0.07*hash(vec2(f, 5.0)))*(1.0 - smoothstep(0.85, 1.0, life));
      s += rad*rad/(dot(p - c, p - c) + 0.002);
    }
    s += smoothstep(-0.45, -0.95, p.y + noise(vec2(p.x*5.0, t*0.8))*0.16)*1.4;
    v = smoothstep(0.85, 1.05, s)*0.75 + line(s - 1.0, 0.16); hot = line(s - 1.0, 0.13) + smoothstep(2.2, 3.5, s)*0.5;
  } else if (m == 8) {     /* ground: the floor splits open and settles */
    vec2 q = vec2(p.x/(0.62 - p.y*0.42), 1.0/(0.62 - p.y*0.42));
    vec2 c = vor(q*2.3 + vec2(0.0, -t*0.18), 0.6);
    float front = fract(t*0.22)*3.2;
    float open = 0.014 + 0.085*smoothstep(0.6, 0.0, abs(length(q - vec2(0.0, 1.6)) - front));
    float cracks = line(c.y - c.x, open);
    float floorMask = smoothstep(0.28, -0.1, p.y)*smoothstep(1.05, 0.5, abs(p.x));
    v = cracks*floorMask*1.1; hot = smoothstep(0.04, 0.085, open)*cracks*floorMask;
    float dust = smoothstep(0.55, 0.9, fbm(vec2(p.x*3.0 - t*0.7, p.y*5.0)))*smoothstep(0.7, -0.4, p.y)*smoothstep(-1.0, -0.3, p.y);
    v += dust*0.55;
  } else if (m == 9) {     /* flying: curling streamlines */
    vec2 q = p;
    for (int i = 0; i < 3; i++) {
      vec2 c = vec2(sin(t*0.3 + float(i)*2.1)*0.5, cos(t*0.23 + float(i)*2.6)*0.42);
      vec2 d = q - c; q = c + rot(1.9*exp(-dot(d, d)*7.0)*(i == 1 ? -1.0 : 1.0))*d;
    }
    float lanes = fract(q.y*6.5 + sin(q.x*2.2)*0.55);
    float dash = smoothstep(0.35, 0.85, noise(vec2(q.x*2.4 - t*1.9, floor(q.y*6.5 + sin(q.x*2.2)*0.55)*7.0)));
    v = line(lanes - 0.5, 0.11)*dash*smoothstep(1.05, 0.55, r); hot = v*line(lanes - 0.5, 0.05)*1.4;
  } else if (m == 10) {    /* psychic: space bent by thought */
    float w = sin(t*0.9)*0.5 + 1.3;
    vec2 q = p*(1.0 + 0.55*exp(-r*r*5.0)*w);
    q = rot(sin(r*5.0 - t*1.4)*0.5)*q;
    vec2 g = abs(fract(q*5.0) - 0.5);
    float grid = line(min(g.x, g.y), 0.045)*smoothstep(0.98, 0.45, r);
    float rings = line(fract(r*4.5 - t*0.45) - 0.5, 0.07)*smoothstep(1.0, 0.3, r);
    float eye = line(length(p*vec2(1.0, 2.3 + sin(t*1.3)*0.5)) - 0.3, 0.02);
    v = grid*0.5 + rings*0.75 + eye; hot = eye + rings*0.3;
  } else if (m == 11) {    /* bug: breathing hive and beating membranes */
    vec2 h = p*5.5; vec2 s = vec2(1.0, 1.732);
    vec2 h1 = mod(h, s) - s*0.5, h2 = mod(h - s*0.5, s) - s*0.5;
    vec2 g = dot(h1, h1) < dot(h2, h2) ? h1 : h2; vec2 id = h - g;
    vec2 ag = abs(g); float hx = max(ag.x, dot(ag, vec2(0.5, 0.866)));
    float pulse = 0.5 + 0.5*sin(t*2.4 - length(id)*0.9 + hash(id)*2.0);
    float comb = (line(hx - 0.44, 0.05) + smoothstep(0.4, 0.0, hx)*pow(pulse, 4.0)*0.8)*smoothstep(0.75, 0.3, r);
    float flap = 0.75 + 0.25*sin(t*13.0);
    vec2 w = vec2(abs(p.x), p.y);
    vec2 q = rot(-0.5)*(w - vec2(0.55, 0.22)); q.y /= 0.38*flap;
    float wing = line(length(q) - 0.42, 0.04) + line(fract(atan(q.y, q.x)*3.0) - 0.5, 0.05)*step(length(q), 0.42)*0.5;
    v = comb + wing; hot = comb*pulse;
  } else if (m == 12) {    /* rock: faceted slabs grinding past each other */
    vec2 q = rot(t*0.09)*p*3.1;
    vec2 n = floor(q), f = fract(q); float d = 8.0; vec2 id = vec2(0.0), off = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j)); vec2 o = vec2(hash(n + g), hash(n + g + 7.7));
      float dd = abs(g.x + o.x - f.x) + abs(g.y + o.y - f.y);
      if (dd < d) { d = dd; id = n + g; off = g + o - f; }
    }
    float shade = 0.35 + 0.65*clamp(dot(normalize(vec3(-off*1.4, 0.7)), normalize(vec3(cos(t*0.4), 0.6, 0.55))), 0.0, 1.0);
    float body = smoothstep(0.92, 0.82, r + hash(id)*0.22);
    v = body*(0.35 + shade*0.65)*smoothstep(1.02, 0.86, d); hot = body*pow(shade, 3.0);
  } else if (m == 13) {    /* ghost: veils that drift and fold */
    vec2 q = p + vec2(fbm(p*1.8 + vec2(0.0, -t*0.22)), fbm(p*1.8 + vec2(5.2, t*0.17)))*0.9 - 0.45;
    float veil = fbm(q*2.6 + vec2(t*0.08, -t*0.3));
    float fold = pow(1.0 - abs(veil - 0.5)*2.0, 9.0);
    v = (smoothstep(0.42, 0.85, veil)*0.55 + fold*0.75)*smoothstep(1.05, 0.3, length(p*vec2(1.1, 0.9))); hot = fold;
  } else if (m == 14) {    /* dragon: two coiling currents */
    for (int i = 0; i < 2; i++) {
      float s = i == 0 ? 1.0 : -1.0;
      float x = sin(p.y*4.2 - t*2.4*s + float(i)*3.14159)*(0.48 - p.y*p.y*0.18);
      float depth = cos(p.y*4.2 - t*2.4*s + float(i)*3.14159);
      float d = p.x - x - (fbm(vec2(p.y*7.0 - t*3.0, float(i)*9.0)) - 0.5)*0.17;
      float body = (0.013 + 0.008*depth)/(abs(d) + 0.012)*smoothstep(1.0, 0.55, abs(p.y));
      v += body*(0.65 + 0.35*depth); hot += line(d, 0.02)*(float(i));
      v += smoothstep(0.75, 0.95, noise(vec2(d*14.0, p.y*24.0 - t*9.0)))*line(d, 0.14)*0.8;
    }
    v *= 0.85;
  } else if (m == 15) {    /* dark: light falling into a void */
    float sw = a + 2.6/(r + 0.22) - t*1.1;
    float arms = pow(0.5 + 0.5*sin(sw*3.0), 3.0)*(0.55 + 0.45*fbm(vec2(sw*2.0, r*6.0)));
    float disc = smoothstep(0.9, 0.35, r)*smoothstep(0.2, 0.34, r);
    float rim = line(r - 0.25 - noise(vec2(a*7.0, t*2.0))*0.025, 0.035);
    v = arms*disc + rim*1.2; hot = rim + arms*disc*smoothstep(0.55, 0.3, r)*0.5;
  } else if (m == 16) {    /* steel: meshed gears with a brushed sheen */
    for (int i = 0; i < 3; i++) {
      vec2 c = i == 0 ? vec2(-0.24, 0.08) : (i == 1 ? vec2(0.37, -0.2) : vec2(0.24, 0.45));
      float R = i == 0 ? 0.36 : (i == 1 ? 0.27 : 0.17);
      float dir = i == 0 ? 1.0 : -1.0;
      vec2 q = p - c; float rr = length(q); float aa = atan(q.y, q.x) + dir*t*0.35/R*0.3;
      float teeth = R + 0.028*smoothstep(-0.35, 0.35, sin(aa*floor(R*48.0)));
      float body = smoothstep(0.008, 0.0, rr - teeth)*smoothstep(0.0, 0.008, rr - R*0.34);
      float spokes = step(rr, R*0.74)*step(R*0.42, rr)*step(0.55, sin(aa*5.0));
      body *= 1.0 - spokes;
      float brushed = 0.55 + 0.25*noise(vec2(rr*190.0, float(i))) + 0.35*pow(abs(cos(atan(q.y, q.x) - 0.8 - sin(t*0.5)*0.6)), 8.0);
      v = max(v, body*brushed); hot = max(hot, body*smoothstep(0.75, 1.05, brushed) + line(rr - teeth, 0.006));
    }
  } else {                 /* fairy: prismatic glints drifting upward */
    for (int i = 0; i < 14; i++) {
      float f = float(i);
      float life = fract(t*0.09*(0.6 + hash(vec2(f, 1.0))) + hash(vec2(f, 2.0)));
      vec2 c = vec2((hash(vec2(f, 3.0)) - 0.5)*1.5 + sin(t*0.6 + f)*0.09, -0.8 + life*1.6);
      vec2 q = rot(hash(vec2(f, 4.0))*0.8 - 0.4)*(p - c);
      float tw = pow(0.5 + 0.5*sin(t*2.6 + f*2.3), 2.0)*sin(life*3.14159);
      float star = (0.0009/(abs(q.x*q.y)*14.0 + 0.0022))*smoothstep(0.17, 0.0, length(q));
      v += star*tw + smoothstep(0.075, 0.0, length(q))*0.35*tw; hot += star*tw;
    }
    float petal = line(r - 0.5 - 0.07*sin(a*6.0 + t), 0.012) + line(r - 0.66 - 0.05*sin(a*8.0 - t*0.8), 0.006);
    v += petal*0.7;
  }
  hot = clamp(hot, 0.0, 1.0);
  return clamp(v, 0.0, 1.4);
}
`;

export interface Phenomenon {
  mesh: Mesh;
  update: (dt: number, intensity: number) => void;
  setTypes: (a: TypeId, b?: TypeId) => void;
  uniforms: Record<string, { value: unknown }>;
}

/** `round` > 0 keeps it inside a soft circle. */
export function phenomenon(types: TypeId[], size: number, dark: boolean, o: { alpha?: number; round?: number; seed?: number } = {}): Phenomenon {
  // On white paper the deep tones turn to soot, so light theme paints with the
  // saturated ones and lifts only the darkest.
  const P = (t: TypeId) => {
    if (dark) return palette(t, true);
    const [deep, bright, accent] = palette(t, true);
    // pale "bright" tones (Flying, Ice, Steel…) would vanish on white: lean on the deep one
    const hsl = { h: 0, s: 0, l: 0 };
    const lift = bright.getHSL(hsl, SRGBColorSpace).l > 0.72 ? 0.15 : 0.6;
    return [deep.clone(), deep.clone().lerp(bright, lift), deep.clone().lerp(accent, 0.5)] as ReturnType<typeof palette>;
  };
  const a = P(types[0]), b = P(types[1] ?? types[0]);
  const material = shader(`
    uniform int uA, uB; uniform float uAlpha, uRound, uLight;
    uniform vec3 uA0, uA1, uA2, uB0, uB1, uB2;
    ${FIELDS}
    void main(){
      vec2 p = (vUv - 0.5)*2.0;
      vec3 col; float alpha;
      float hot; float v;
      if (uB < 0) {
        v = field(uA, p, uTime, hot);
        col = mix(mix(uA0, uA1, clamp(v*1.1, 0.0, 1.0)), uA2, hot*0.7) + hot*hot*0.55*(1.0 - uLight);
        alpha = v;
      } else {
        float hb, ha;
        float vb = field(uB, p*1.04, uTime*0.85 + 3.0, hb);
        /* B bends the space A lives in */
        vec2 bend = vec2(vb - 0.35)*vec2(0.11, -0.08) + vec2(noise(p*3.0 + uTime*0.3) - 0.5, noise(p*3.0 - uTime*0.3) - 0.5)*0.1*vb;
        float va = field(uA, p + bend, uTime, ha);
        vec3 ca = mix(mix(uA0, uA1, clamp(va*1.1, 0.0, 1.0)), uA2, ha*0.7);
        vec3 cb = mix(mix(uB0, uB1, clamp(vb*1.1, 0.0, 1.0)), uB2, hb*0.7);
        float wb = vb*(0.55 + va*0.9);
        col = (ca*va + cb*wb)/max(0.001, va + wb);
        float fuse = va*vb;
        col += mix(uA2, uB2, 0.5)*fuse*(1.0 - uLight)*0.9;
        alpha = max(va, wb) + fuse*0.3;
        v = alpha;
      }
      if (uRound > 0.0) alpha *= smoothstep(1.0, 1.0 - uRound, length(p));
      alpha = clamp(alpha*uAlpha, 0.0, 1.0);
      if (alpha < 0.012) discard;
      gl_FragColor = vec4(col*(1.0 + (1.0 - uLight)*0.35), alpha);
      #include <colorspace_fragment>
    }`, {
    uTime: (o.seed ?? 0) + 4, uA: TYPE_IDS.indexOf(types[0]), uB: types[1] ? TYPE_IDS.indexOf(types[1]) : -1, uAlpha: o.alpha ?? 1, uRound: o.round ?? 0.25, uLight: dark ? 0 : 1,
    uA0: a[0], uA1: a[1], uA2: a[2], uB0: b[0], uB1: b[1], uB2: b[2],
  }, { additive: dark });
  material.precision = 'highp';
  const mesh = new Mesh(new PlaneGeometry(size, size), material);
  const base = o.alpha ?? 1;
  return {
    mesh,
    uniforms: material.uniforms,
    update(dt, intensity) {
      material.uniforms.uTime.value += dt;
      material.uniforms.uAlpha.value = Math.min(1, base * intensity);
    },
    setTypes(x, y) {
      const px = P(x), py = P(y ?? x);
      material.uniforms.uA.value = TYPE_IDS.indexOf(x);
      material.uniforms.uB.value = y ? TYPE_IDS.indexOf(y) : -1;
      (['uA0', 'uA1', 'uA2'] as const).forEach((k, i) => (material.uniforms[k].value = px[i]));
      (['uB0', 'uB1', 'uB2'] as const).forEach((k, i) => (material.uniforms[k].value = py[i]));
    },
  };
}
