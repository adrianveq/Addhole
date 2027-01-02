# Addhole

[![CI](https://github.com/adrianveq/Addhole/actions/workflows/ci.yml/badge.svg)](https://github.com/adrianveq/Addhole/actions/workflows/ci.yml)

**W-hole new possibilities for fast 3D creation.**

Lightweight browser CAD and 3D print preparation studio running 100% locally on desktop, tablet, and mobile. Powered by React 18, TypeScript, Vite 6, Three.js, `manifold-3d` (WASM), and `three-bvh-csg`.

## Features

- **Primitives & 3D Text**: 13 parametric shapes (`box`, `roundedBox`, `cylinder`, `sphere`, `hemisphere`, `cone`, `pyramid`, `prism`, `torus`, `pipe`, `wedge`, `arch`, `text`) with editable shape parameters, per-edge chamfer/fillet controls, and 3D text extrusion using **59 bundled `.ttf` fonts** (including full Polish `latin-ext` support and watertight bending along curved surfaces).
- **Boolean CSG & Assemblies**: Non-destructive grouping, subtract/union/intersect booleans, instance linking, split/merge, and nested assembly hierarchies processed in a cancellable Web Worker (`manifold-3d` + `three-bvh-csg`).
- **Cutting Tools & Connectors**: **Plane**, **Section**, **Curve** (with auto-loop), and bendable **Line** cuts, plus optional 3D print **Key**, **Snap**, **Magnet**, and **Dowel** connectors with live clearance preview.
- **Mesh Editing & Analysis**: Topological **Bevel** (chamfer/fillet), **Deform** (Taper, Twist, Bend up to ±360° with regions and profiles), **Hollow** & **Inflate** with live previews, **Simplify** (decimation with stage progress), **Remesh**, watertightness checks, and overhang visualization.
- **Array & Precision Layout**: **Linear**, **Grid** (with stagger), and **Radial**/helix arrays with interactive 3D count pills, **Magnetic Object Snap** + **Grid Snap**, **Auto-Arrange** on the build plate, Align/Distribute/Mirror/Flip, and **Measure** (**Points**, **Edge**, and **Circle Ø / Arc** with scale-to-fit).
- **2D → 3D**: Multi-color **SVG** contour extrusion and **PNG/JPG/WebP** image conversion to 3D shapes or cropped **lithophanes**.
- **Print-Ready I/O**:
  - **Import**: `STL`, `3MF` (custom parser supporting Bambu/Orca configs, colors, and `negative_part` holes), `OBJ`, `GLB`/`GLTF`, `STEP` (self-hosted OCCT WASM), `SVG`, `PNG`/`JPG`/`WEBP`, `.aho` (legacy `.adiv`/`.ah3d` read-only).
  - **Export**: `STL`, `STL (.zip)`, `OBJ`, `GLB`, `3MF` (watertight, multi-color, `<components>`), and **Technical Drawing PDF** (ISO Method E orthographic views, isometric view, dimensions, wood/metal texture overlays).
- **Local-First PWA**: Works offline via Service Worker precaching, binary `Float32Array` IndexedDB autosave with corruption recovery, Undo/Redo history, snapshot capture, full **EN/PL** localization, responsive desktop/mobile UI (including two-finger gestures), and cookieless optional analytics (Umami, opt-out in About → Privacy).

## Quick Start

```bash
npm install
npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite development server |
| `npm run build` | Type-check (`tsc`) and build production bundle (`dist/`) |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run Vitest unit tests |
| `npm run typecheck:tests` | Type-check test files via `tsconfig.test.json` |
| `npm run test:e2e` | Run Playwright E2E smoke tests (`e2e/smoke.spec.ts`) |

## URL Query Parameters

- `?lang=pl` / `?lang=en`: force the UI language (cleaned from the URL bar after applying).

## Project Structure

- `src/App.tsx`: Top-level editor shell, state wiring, modals, and tool orchestration.
- `src/components/ViewportCanvas.tsx`: Three.js viewport, OrbitControls, raycasting, gizmos, and overlays.
- `src/components/viewport/`: Modular viewport hooks & overlays (`useViewportBevel`, `useViewportArrayPreview`, `useViewportCutPlanePreview`, `useViewportOrganicCut`, `useViewportLineCut`, `useViewportMeasure`, `ViewportArrayOverlays`, `measureSavedInteractions`, etc.).
- `src/components/toolbar/`: Top toolbar and modular Objects/Assembly tree (`ObjectsTreePanel`, `ObjectsTreeRow`, `ObjectsHeaderActions`, `ObjectsMeasurementsSection`, `useHierarchyDrag`).
- `src/components/inspector/`: Context-sensitive inspector sections (transforms, primitives, bevel, deform, hollow, inflate, cuts, connectors, text, remesh).
- `src/components/modals/`: Export, Technical Drawing PDF, SVG, Plate Settings, Rounded Box, Shortcuts, Changelog, About/Privacy.
- `src/hooks/`: Extracted state & action hooks (`useAssemblyCsgCache`, `useGroupIsolation`, `useArrayState`, `useCutActions`, `useBevelActions`, `useExportActions`, `useAutosave`, `useUndoRedo`, `useKeyboardShortcuts`, `useMeasurements`, `useUiTheme`, etc.).
- `src/three/`: Geometry engine, CSG worker (`groupCsg.worker.ts`), primitives, bevel topology, cuts, connectors, deform, hollow, text, image-to-3D, snapping, shaders, and measurement math.
- `src/utils/`: Custom 3MF/OBJ/GLB/STEP/SVG loaders, `.aho` / IndexedDB storage, geometry lifecycle refcounting, technical drawing PDF export, plate arrangement, and diagnostics.
- `src/i18n/`: English and Polish translations.
- `public/`: Self-hosted `Inter` and 3D text `.ttf` fonts, local `occt-import-js` WASM runtime, Service Worker, and media.
- `e2e/`: Playwright E2E smoke tests.

## Deployment

Run `npm run build` and deploy `dist/` to Vercel, Netlify, Cloudflare Pages, or any static host (production: `https://addhole.adivi.pl`).
