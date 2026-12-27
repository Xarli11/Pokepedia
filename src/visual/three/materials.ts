import {
  AdditiveBlending, Color, FrontSide, MeshPhysicalMaterial, NormalBlending, type ColorRepresentation, type Texture,
} from 'three';

export const color = (c: ColorRepresentation, boost = 1) => new Color(c).multiplyScalar(boost);
/** Glows add light on dark surfaces and paint over light ones. */
export const blending = (dark: boolean) => (dark ? AdditiveBlending : NormalBlending);

export interface SurfaceOptions {
  color: ColorRepresentation;
  envMap: Texture;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
}

export function surface(o: SurfaceOptions) {
  return new MeshPhysicalMaterial({
    color: o.color,
    metalness: o.metalness,
    roughness: o.roughness,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    envMap: o.envMap,
    envMapIntensity: 0.9,
    side: FrontSide,
    clearcoat: o.clearcoat ?? 0,
    clearcoatRoughness: 0.15,
  });
}
