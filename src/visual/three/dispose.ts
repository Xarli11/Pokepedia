import { InstancedMesh, Material, Mesh, Object3D, Texture } from 'three';

/** Frees every GPU resource reachable from `root`. Shared objects are safe: dispose() is idempotent. */
export function disposeTree(root: Object3D) {
  root.traverse((o) => {
    const mesh = o as Mesh;
    mesh.geometry?.dispose();
    const materials = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of materials as Material[]) {
      // envMap belongs to the host (one per renderer), not to the scene.
      for (const [key, value] of Object.entries(m)) if (key !== 'envMap' && value instanceof Texture) value.dispose();
      const uniforms = (m as unknown as { uniforms?: Record<string, { value: unknown }> }).uniforms;
      if (uniforms) for (const u of Object.values(uniforms)) if (u?.value instanceof Texture) u.value.dispose();
      m.dispose();
    }
    if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose();
  });
}
