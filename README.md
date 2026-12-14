# Addhole

**W-hole new possibilities for fast 3D creation.**

Add holes, group, hollow, and extrude SVGs or images. Everything runs locally on your PC, tablet, or mobile with print-ready STL and 3MF export.

## What you can do
- **Cut holes & combine shapes** — Subtract, union, intersect, or group parts into assemblies without freezing the browser.
- **Hollow & Deform** — Shell out models to save filament, inflate/shrink walls, or bend and twist geometry with non-destructive deformers.
- **Turn 2D into 3D** — Drop in an SVG for multi-color extrusion, or turn any PNG/JPG into a 3D shape or lithophane.
- **Start from primitives or text** — Box, cylinder, sphere, dome, cone, pyramid, hex prism, torus, wedge, arch, pipe, plus 3D extruded text with custom fonts.
- **Clean up & tweak meshes** — Chamfer, fillet, decimate, split, or merge parts right in the viewport.
- **Measure & line things up** — Interactive 3D gizmos, point-to-point distance measuring (with scale-to-fit), align guides, and clipping planes.
- **Print-ready I/O** — Open `STL`, `3MF`, `STEP`, `SVG`, `PNG`, `JPG`; export `STL` and `3MF` ready for your slicer.
- **100% local** — Runs in your browser on PC, tablet, or phone with automatic IndexedDB saves, `.ah3d` project files, and EN/PL UI.

## Quick Start

```bash
npm install
npm run dev
```

## Build for Production / Online Hosting

```bash
npm run build
```

Upload the generated `dist/` folder to Vercel, Netlify, Cloudflare Pages, or any static hosting (e.g. `studio.adivi.pl`), or embed it in Framer via an `<iframe>`.

### Optional URL Query Parameters
- `?model=https://example.com/part.stl&name=Part` — auto-load an initial STL/3MF/STEP/SVG file
- `?bg=#0F172A&accent=#10727F` — customize theme colors via URL

## Folder Structure
- `src/types/editor.ts` — Shared TypeScript interfaces (`SceneObject`, `EditorProps`, etc.)
- `src/constants/editorConfig.ts` — App constants, color palette, default settings
- `src/utils/format.ts` — Formatting, IDs, blob download
- `src/utils/projectStorage.ts` — IndexedDB autosave & `.adiv` JSON serialization
- `src/utils/fileLoaders.ts` — SVG multi-color extrusion, colored 3MF import/export, lazy STEP (OCCT) decoder
- `src/three/geometryOps.ts` — Parametric primitives, fillet/chamfer box, CSG booleans, mesh decimation, coplanar face detection, split/merge
- `src/three/sceneHelpers.ts` — Build plate grid, 18 cm scale banana, selection brackets, bed contact highlight
- `src/three/gizmo.ts` — Move / Rotate / Scale 3D viewport gizmo
- `src/components/` — Modular UI panels, modals, context menu, icons, and 3D viewport
