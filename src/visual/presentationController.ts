// Which scene is on the artwork card. No DOM and no Three.js here, so loading,
// cancellation and failure are unit tested.
import { is3D, type Presentation, type Presentation3D } from './preferences';

export interface Mounted { dispose: () => void }

export interface ControllerDeps {
  canRender3D: () => boolean;
  schedule: (run: () => void) => void;
  /** Loads the chunks and mounts the scene; `onError` reports a later failure. */
  load: (kind: Presentation3D, onError: () => void) => Promise<Mounted>;
  /** true while a 3D choice is being covered by the elemental chamber */
  onState: (fallback: boolean) => void;
}

export function createPresentationController(deps: ControllerDeps) {
  let mounted: Mounted | null = null;
  /** Every change invalidates whatever was still loading. */
  let run = 0;
  let destroyed = false;

  const release = () => {
    run++;
    mounted?.dispose();
    mounted = null;
  };

  return {
    show(kind: Presentation) {
      if (destroyed) return;
      release();
      deps.onState(false);
      if (!is3D(kind)) return;
      if (!deps.canRender3D()) return deps.onState(true);

      const mine = run;
      const fail = () => {
        if (mine !== run) return;
        release();
        deps.onState(true);
      };
      deps.schedule(() => {
        if (mine !== run) return;
        deps.load(kind, fail).then((scene) => {
          if (mine !== run) scene.dispose();
          else mounted = scene;
        }, fail);
      });
    },
    destroy() {
      release();
      destroyed = true;
    },
  };
}
