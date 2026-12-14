// Mounts one scene on one canvas with plain Three.js and owns everything it
// allocates: the loop pauses off screen and in hidden tabs, and dispose() frees
// GPU resources, listeners and the WebGL context itself.
import {
  Group, NoToneMapping, PMREMGenerator, PerspectiveCamera, Scene, SRGBColorSpace, TextureLoader, Vector2,
  WebGLRenderer, type Texture, type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { damp } from './anim';
import type { SceneFactory, SceneInput, SceneInstance } from './contracts';
import { disposeTree } from './dispose';

export interface StageOptions {
  factory: SceneFactory;
  input: SceneInput;
  /** particle count multiplier */
  density: number;
  /** image URL per Pokémon id (scenes that draw the artwork) */
  artworkUrl?: (id: number) => string;
  speed?: number;
  /** reduced motion: paint the finished state once */
  still?: boolean;
  /** canvas opacity, per theme */
  presence?: number;
  /** element whose pointer moves the camera; the canvas itself stays click-through */
  pointerTarget?: HTMLElement;
  onEvent?: (event: string, payload?: unknown) => void;
  /** the WebGL context or the artwork was lost: the caller restores its fallback */
  onError?: () => void;
}

export interface Stage { action: (name: string) => void; dispose: () => void }

/** Throws when a renderer or the scene cannot be created, leaving nothing behind. */
export function mountStage(host: HTMLElement, o: StageOptions): Stage {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  if (o.presence !== undefined) canvas.style.setProperty('--visual-presence', String(o.presence));
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 200);
  camera.position.set(0, 0, 7);
  const textures = new Map<number, Promise<Texture>>();
  let env: WebGLRenderTarget | null = null;
  let instance: SceneInstance | null = null;
  let disposed = false;
  let frame = 0;
  let visible = true;
  let t = 0;
  let last = performance.now();
  let dirty = 4;
  const cursor = new Vector2(), goal = new Vector2();

  const step = (dt: number) => instance?.update({ dt, t, cursor, intensity: 1 });
  const draw = () => renderer.render(scene, camera);
  /** Static views show the finished state, not frame 0. */
  const settle = () => {
    if (disposed) return;
    for (let i = 0; i < 160; i++) { t += 0.05; step(0.05); }
    draw();
    canvas.classList.add('visual-on');
  };

  const loop = (now: number) => {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000) * (o.speed ?? 1);
    last = now;
    t += dt;
    cursor.x = damp(cursor.x, goal.x, 4, dt);
    cursor.y = damp(cursor.y, goal.y, 4, dt);
    step(dt);
    draw();
    canvas.classList.add('visual-on');
    frame = requestAnimationFrame(loop);
  };
  const wake = () => {
    if (disposed) return;
    if (o.still) { if (dirty-- > 0) requestAnimationFrame(settle); return; }
    if (!frame && visible && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(loop); }
  };

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    instance?.resize?.(w / h);
    dirty = Math.max(dirty, 1);
    wake();
  };

  const ro = new ResizeObserver(resize);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); });
  const onVisibility = () => wake();
  const onLost = (e: Event) => { e.preventDefault(); if (!disposed) o.onError?.(); };
  const onPointer = (e: PointerEvent) => {
    if (o.still) return;
    const r = canvas.getBoundingClientRect();
    if (e.type === 'pointerleave') goal.set(0, 0);
    else goal.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    canvas.removeEventListener('webglcontextlost', onLost);
    o.pointerTarget?.removeEventListener('pointermove', onPointer);
    o.pointerTarget?.removeEventListener('pointerleave', onPointer);
    if (instance) disposeTree(instance.root);
    textures.forEach((p) => void p.then((tx) => tx.dispose(), () => {}));
    env?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    instance = o.factory({
      input: o.input,
      density: o.density,
      camera,
      artwork: (id) => {
        let pending = textures.get(id);
        if (!pending) {
          pending = new TextureLoader().loadAsync(o.artworkUrl?.(id) ?? '').then((tx) => {
            tx.colorSpace = SRGBColorSpace;
            tx.anisotropy = 4;
            if (disposed) tx.dispose(); else if (o.still) requestAnimationFrame(settle);
            return tx;
          });
          pending.catch(() => { if (!disposed) o.onError?.(); });
          textures.set(id, pending);
        }
        return pending;
      },
      environment: () => {
        if (!env) {
          const pmrem = new PMREMGenerator(renderer);
          const room = new RoomEnvironment();
          env = pmrem.fromScene(room, 0.04);
          disposeTree(room);
          pmrem.dispose();
        }
        return env.texture;
      },
      invalidate: () => { dirty = Math.max(dirty, 1); if (o.still) wake(); },
      emit: (event, payload) => o.onEvent?.(event, payload),
    });
    const mount = new Group();
    mount.add(instance.root);
    scene.add(mount);
    host.appendChild(canvas);
    canvas.addEventListener('webglcontextlost', onLost);
    o.pointerTarget?.addEventListener('pointermove', onPointer);
    o.pointerTarget?.addEventListener('pointerleave', onPointer);
    document.addEventListener('visibilitychange', onVisibility);
    ro.observe(host);
    io.observe(host);
    resize();
    wake();
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    action(name) { instance?.action?.(name); dirty = 1; wake(); },
    dispose,
  };
}
