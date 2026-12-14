export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let webgl: boolean | undefined;
export function hasWebGL(): boolean {
  if (webgl === undefined) {
    try {
      const context = document.createElement('canvas').getContext('webgl2');
      webgl = !!context;
      // Browsers cap the number of live contexts: give the probe's back.
      context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
}
