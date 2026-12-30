# Addhole — Project Map & Guidelines

Lightweight browser CAD & 3D print preparation studio (React 18, TypeScript, Vite 6, Three.js `0.160.0`, `manifold-3d` WASM, `three-bvh-csg`, `opentype.js`, `fflate`, IndexedDB, PWA).

## Key Files
- `src/App.tsx` (~7650 LOC) — Main editor state, Undo/Redo history, keyboard shortcuts, file import/export (`.stl`, `.3mf`, `.step`, `.svg`, `.png`/`.jpg`/`.webp`, `.aho`; legacy `.adiv`/`.ah3d` open only), autosave to IndexedDB.
- `src/components/ViewportCanvas.tsx` (~7950 LOC) — Three.js scene, OrbitControls, raycasting, gizmos, clipping planes, callout overlays.
- `src/components/InspectorPanel.tsx` (~3860 LOC) — Right panel: transforms, primitive dimensions, `chamfer`/`fillet`, `inflate`, `hollow`, `remesh`, `TextFontPicker`.
- `src/components/TopToolbar.tsx` (~2100 LOC) — Top toolbar + Objects/Assembly tree panel.
- `src/components/Modals.tsx` & `src/components/ImageImportModal.tsx` — SVG import, 2D image import (Shape + Lithophane with crop), Rounded Box, Snapshot, Confirm dialogs.
- `src/components/ErrorBoundary.tsx` & `src/components/StepperNumberInput.tsx` — Global error boundary; standard numeric input with `+`/`-` buttons.
- `src/three/geometryOps.ts` (~2870 LOC) — Primitives, `chamfer`/`fillet`, CSG booleans, decimation, hollow/inflate, split/merge.
- `src/three/groupCsgWorker.ts` & `src/three/groupCsg.worker.ts` — Web Worker queue for CSG & export (terminates worker on cancel).
- `src/three/textShape.ts` — 3D text extrusion via `opentype.js` using lazy-loaded `.ttf` fonts in `public/fonts/` (full Polish `latin-ext` support).
- `src/three/imageTo3d.ts` — Raster image to 3D: Marching Squares + Douglas-Peucker for Shape, heightmap mesh with inner frame wall for Lithophane.
- `src/utils/projectStorage.ts` — `.aho` JSON serialization (legacy `.adiv`/`.ah3d` read-only), binary `Float32Array` autosave in IndexedDB, NaN/Infinity sanitization.
- `src/utils/fileLoaders.ts` — SVG contour extrusion, 3MF import/export, lazy STEP (`occt-import-js`) loader.
- `src/utils/geometryLifecycle.ts` — Refcounted `BufferGeometry` disposal for Undo/Redo.

## Rules & Notes for Future Edits
- **Simple, concise, efficient code**: Always write the simplest, shortest, correct, and performant code possible — avoid unnecessary complexity, boilerplate, or over-engineering.
- **Small, modular files (prefer splitting over appending)**: Actively plan changes to avoid creating or growing very large files. Always decompose logic into smaller, cohesive, easily editable modules — extract hooks (`src/hooks/`), helpers (`src/utils/`, `src/components/viewport/`), or sub-components instead of appending to monoliths (`src/App.tsx`, `src/components/ViewportCanvas.tsx`, `src/components/toolbar/ObjectsTreePanel.tsx`, `src/components/InspectorPanel.tsx`).
- **Token efficiency**: Use as few tokens as possible (concise replies, targeted reads/searches, avoid unnecessary context), but don't hesitate to expand context/limits when a task genuinely requires it.
- **Brand name**: Always write the app name as `Addhole` (never `AddHole`).
- **Do not alter** core grouping, boolean CSG, or existing tool behaviors unless explicitly asked.
- **Vector Pen** is scheduled for a full future rewrite — avoid small patches to it.
- Use `StepperNumberInput` for numeric inputs in modals/panels (always with `decimals={2}` and `fmt()` for length `mm`/`cm` inputs and readouts so values always display 2 decimal places without jitter).
- **Viewport overlay layering**: All in-viewport callouts, pills, and drag overlays (like `TransformAxisValueLabel`, `BevelValueLabel`, `arrayHandlePills`, `arrayDragOverlay`) MUST use `position: "absolute"` inside the viewport container with `zIndex <= 6` (never `position: "fixed"` with high `zIndex`) so they always stay strictly behind floating panels (`Objects`, `Inspector`, `TopToolbar`, `TransformBar`, `BottomBar`).
- **Build Verification (Vercel safety)**: Always run `npm run build` (`tsc && vite build`) after code edits and verify it passes (exit code 0) before finishing a task or pushing.

## Versioning & Changelog
- Maintain `CHANGELOG.md` (and `CHANGELOG.pl.md`, Keep a Changelog format) under `[Unreleased]` for user-facing changes, or wait until release.
- **Do NOT** bump `package.json` `"version"` or create a new version section in `CHANGELOG.md` for individual bugfixes or minor tweaks (multiple fixes should batch into one version).
- **Only** bump `package.json` `"version"` and finalize the `CHANGELOG.md` entry when preparing a commit/push or when the user explicitly asks for a version bump.
- **MINOR** / **MAJOR**: Suggest a version bump to the user before changing `package.json` when adding major features or making breaking changes.
- **Translation Review on Release**: Whenever creating a new version or finalizing `CHANGELOG.md` / `CHANGELOG.pl.md`, automatically review translations in `src/i18n/translations.ts` (and any newly added UI strings across components) for missing keys, hardcoded untranslated text, or awkward phrasing, and update/improve them.
- **Lightweight Sanity Check on Release**: Whenever creating a new version or finalizing the changelog, perform a low-cost check for bugs—especially critical ones—by running `npm run build` and `npm test` (and `npm run typecheck:tests` if tests changed) plus a quick review of `git diff` for obvious crashes, data loss/storage issues, broken imports, unhandled errors, or regressions. Clearly report any findings (especially critical issues) to the user before proceeding with release/push.
