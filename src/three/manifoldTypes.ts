import type {
  CrossSection,
  Manifold,
  ManifoldToplevel,
  Mesh,
} from "manifold-3d"

export type ManifoldApi = ManifoldToplevel
export type ManifoldInstance = Manifold
export type CrossSectionInstance = CrossSection
export type ManifoldMesh = Mesh
export type DeletableManifold = { delete(): void }
