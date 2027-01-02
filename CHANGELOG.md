# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.93-alpha] - 2027-01-02
### Added
- **Interactive Plane Cut Connectors (`planeCutConnectors.ts`, `planeCutSection2d.ts`, `useViewportPlaneCutConnectors.ts`, `CutSection.tsx`, `useCutActions.ts`, `cavityMaterial.ts`)**: Added interactive connector placement directly on the Plane Cut cross-section with 2D section contour extraction, live 3D previews, cavity visualization, and unit tests (`planeCutConnectors.test.ts`, `planeCutSection2d.test.ts`).
- **Snap Connector (`snapConnector.ts`, `cutConnectors.ts`, `cutConnectors.test.ts`, `CutConnectorControls.tsx`)**: Added a **Snap** (snap-fit) connector type alongside **Key**, **Magnet**, and **Dowel**, with EN/PL localization and unit tests.
- **Cut Connectors for Line Cut & Curve Cut (`cutConnectors.ts`, `cutConnectors.test.ts`, `CutConnectorControls.tsx`, `LineCutSection.tsx`, `CurveCutSection.tsx`, `useCutActions.ts`, `groupCsg.worker.ts`, `groupCsgWorker.ts`, `editor.ts`)**: Added optional **Key** (peg + socket), **Magnet** (pockets on both sides), and **Dowel** (separate peg + sockets) connectors placed at the cut center, with automatic sizing from the cross-section, live 3D preview (including clearance preview), **Size**, **Height**/**Depth**, **Tolerance** controls, side-flip toggle, and unit tests.
- **Bendable Line Cut (`lineCutOps.ts`, `lineCutOps.test.ts`, `useViewportLineCut.ts`, `editor.ts`)**: Added polyline control points (`points?: LineCutPoint[]`) allowing Line Cut blades to be bent between endpoints with updated cutting and preview helpers.
- **Touch Two-Finger Pan & Zoom Handoff in Cut Tools (`touchTwoFingerHandoff.ts`, `useViewportLineCut.ts`, `useViewportOrganicCut.ts`, `ViewportCanvas.tsx`)**: Added direct two-finger pan and pinch-zoom handling when a cut tool intercepts the first touch pointer, latching until all fingers lift to prevent accidental taps or cuts.
- **GitHub Templates & CI Updates (`.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md`, `.github/workflows/ci.yml`, `README.md`)**: Added bug report and feature request issue templates, a pull request template, CI workflow updates, and refreshed documentation in `README.md`.

### Changed
- **Dotted Group Selection Frame & `TransformBar` Polish (`transformBoxRig.ts`, `viewportSceneHelpers.ts`, `TransformBar.tsx`, `styles.css`)**: Switched group selection bounding boxes to dotted lines for clearer distinction from single objects and refined `TransformBar` styling and layout.
- **Modular Refactor of Core Editor Files**: Split large monoliths (`App.tsx`, `ViewportCanvas.tsx`, `ObjectsTreePanel.tsx`, `bevelGeometry.ts`, `bevelTopology.ts`) into cohesive hooks and components (`useArrayState`, `useAssemblyCsgCache`, `useGroupIsolation`, `useMeshOps`, `useMirrorAndSymmetrize`, `viewportSceneSync`, `viewportAlignRig`, `viewportAppearance`, `ViewportArrayOverlays`, `useViewportCutPlanePreview`, `measureSavedInteractions`, `ObjectsHeaderActions`, `ObjectsMeasurementsSection`, `ObjectsTreeRow`, `useHierarchyDrag`, `bevelClipping`, `bevelDescriptors`).
- **Mobile UI & Panel Layout Polish (`ObjectsTreePanel.tsx`, `InspectorPanel.tsx`, `InspectorHeader.tsx`, `AboutModal.tsx`, `ChangelogModal.tsx`, `PrivacyTabContent.tsx`, `AppearancePopover.tsx`, `TransformBar.tsx`, `usePanelLayout.ts`, `useInspectorAppearancePopover.ts`, `styles.css`)**: Improved mobile and portrait responsiveness across panels, modals, and appearance popovers, and accounted for wider `Objects` panels when calculating `TransformBar` bounds.
- **Per-Parameter Primitive Shape Flags (`PrimitiveDimensionsSection.tsx`, `editor.ts`)**: Added `primitiveAppliedParams` so individual primitive shape sliders can be accepted or dismissed independently.
- **Centralized UI Color Tokens (`uiStyles.ts`, `useUiTheme.ts`, `styles.css`, `index.html`, `public/manifest.webmanifest`, `AppearancePopover.tsx`, `BottomBar.tsx`, `BottomBarPopover.tsx`, `ErrorBoundary.tsx`, `ImageImportModal.tsx`, `MeasureOverlay.tsx`, `TopToolbar.tsx`)**: Introduced shared `UI_COLORS` CSS variable tokens across UI components and refined the default dark palette (`#181E26` background, `#10161F` surface, `#E2E8F0` text), updating `theme-color` and `background_color` to match.
- **Unified Cut Side Classification & Preview Helpers (`cutClassification.ts`, `cutPreviewHelpers.ts`, `organicCutOps.ts`, `lineCutOps.ts`, `geometryOps.ts`)**: Extracted canonical cut-normal alignment and area-weighted geometry centroid calculation so Line Cut, Curve Cut, and Cut Connectors consistently agree on kept vs. discarded sides even on concave or bent cuts.
- **Cut Tool Hints & Localization (`CutSection.tsx`, `LineCutSection.tsx`, `CurveCutSection.tsx`, `InspectorSliderRow.tsx`, `translations.ts`)**: Updated the curve cut icon, added `labelTitle` tooltip support to `InspectorSliderRow`, and added EN/PL strings and tooltip hints for cut connectors and cut controls.

### Fixed
- **Technical Drawing Seam Filtering & Primitive/Storage Hardening (`drawingSeamFilter.ts`, `technicalDrawingRenderer.ts`, `primitives.ts`, `hollowOps.ts`, `magneticSnap.ts`, `threemfFormat.ts`, `projectStorage.ts`, `geometryLifecycle.ts`, `public/sw.js`, `vite.config.ts`)**: Refined drawing seam filtering, primitive calculations, hollow/snap/3MF/storage edge cases, and geometry lifecycle handling with expanded unit tests (`hollowOps.test.ts`, `magneticSnap.test.ts`, `organicCutOps.test.ts`, `geometryLifecycle.test.ts`, `projectStorage.test.ts`, `threemfFormat.test.ts`).

## [0.2.92-alpha] - 2027-01-02
### Added
- **Bottom Bar Popovers for Snapping & Overhangs (`BottomBar.tsx`, `BottomBarPopover.tsx`, `SnapOptionsPopover.tsx`, `OverhangOptionsPopover.tsx`, `useLongPress.ts`, `App.tsx`)**: Added quick-access **Snap** and **Overhang** option popovers directly on the bottom bar (right-click on desktop or long-press on touch) with toggles for **Grid snap** (with step input), **Object snap**, **Show overhangs**, and overhang gradient start angle.
- **Parametric Primitive Shape Controls (`primitives.ts`, `primitives.test.ts`, `editor.ts`, `PrimitiveDimensionsSection.tsx`, `usePrimitiveInspectorEdits.ts`, `projectStorage.ts`, `instanceSync.ts`, `geometryOps.ts`)**: Added editable `primitiveParams` (sides, segments, tube steps, cone/pyramid top radius ratio, and arch opening ratio) with unit tests, instance sync, and `.aho` project/autosave persistence, plus independent apply/bake flags for shape and edge controls.
- **Dynamic Inspector Header Context (`InspectorHeader.tsx`, `inspectorHintTools.ts`)**: Transform-like modes now display the selected object's name (or localized multi-object count) in the inspector header.
- **Edge Bevel Slider & Centralized Layering (`EdgeBevelSection.tsx`, `InspectorSliderRow.tsx`, `uiStyles.ts`, `styles.css`)**: Added a live range slider alongside the numeric input for primitive edge chamfer/fillet, enhanced `InspectorSliderRow`, and introduced centralized `Z` layer constants (`viewportOverlay`, `panel`, `welcome`, `banner`, `modal`, `overlay`, `popover`) across panels, popovers, banners, and modals.
- **Inflate Live Ghost Preview (`inflatePreview.ts`, `InflateSection.tsx`, `InspectorPanel.tsx`)**: Added live ghost mesh preview while adjusting the Inflate offset before baking.
- **Autosave Corruption Banner & Persistent Storage (`AutosaveCorruptBanner.tsx`, `useAutosave.ts`, `projectStorage.ts`, `projectFileActions.ts`, `ErrorBoundary.tsx`)**: Added recovery UI when IndexedDB autosave data cannot be loaded, persistent storage requests, a clear-autosave-and-reload action in `ErrorBoundary`, and binary `.aho` encode/decode helpers (`encodeProjectFileBytes` / `decodeProjectFileBytes`) with unit tests (`projectStorage.test.ts`).
- **Self-Hosted OCCT STEP Runtime & SW Precaching (`public/vendor/occt/`, `vite.config.ts`, `public/sw.js`, `vercel.json`)**: Bundled `occt-import-js.js` and `occt-import-js.wasm` locally for offline/reliable STEP import, added build-time Service Worker precache manifest generation (`addholeSwPrecachePlugin`), and adjusted cache headers.
- **Changelog User-Friendly Mode & Playwright E2E Smoke Suite (`ChangelogModal.tsx`, `changelogFormat.ts`, `e2e/smoke.spec.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`, `vitest.config.ts`)**: Added a technical-details toggle in `ChangelogModal` (defaulting to clean user-facing items via `formatChangelogItemForUser`), plus Playwright E2E smoke tests integrated into CI.

### Changed
- **Refined Magnetic Object Snapping (`magneticSnap.ts`, `magneticSnap.test.ts`, `ViewportCanvas.tsx`)**: Tightened snap and plate thresholds (`1.0 mm`), added release hysteresis (`0.35 mm`) and contact-guide caching to prevent jitter during drags, simplified bounds extraction to real mesh geometry, and flushed drag updates inside the main render loop.
- **Main Menu Portal & Transform Bar Reordering (`TopToolbar.tsx`, `TransformBar.tsx`, `useTransformBarOrder.ts`)**: Rendered the top main menu dropdown in a `document.body` portal so it always floats cleanly above panels, improved `TransformBar` drag-and-drop secondary tool reordering (`computeReorderedSecondaryOrder` with unit tests in `useTransformBarOrder.test.ts`), aligned right-bound calculations and overflow menu stacking with `Z`, and wrapped shortcut hints in parentheses.
- **Cut Tools Polish & Auto-Margin (`CurveCutSection.tsx`, `LineCutSection.tsx`, `CutSection.tsx`, `useViewportLineCut.ts`, `useViewportOrganicCut.ts`, `cutPreviewHelpers.ts`, `cutAutoMargin.ts`, `organicCutOps.ts`, `lineCutOps.ts`)**: Streamlined curve/line cut inspector sections using `InspectorSliderRow`, extracted shared cut preview helpers and automatic cut margin calculation, and tightened bevel value label positioning (`BevelValueLabel.tsx`).
- **About Modal & Repo Cleanup (`AboutModal.tsx`, `Icon.tsx`, `addhole.gif`, `choinka-addhole.adiv`)**: Refreshed `AboutModal` layout and icons, and removed obsolete demo assets (`addhole.gif`, `choinka-addhole.adiv`).
- **Localization (`translations.ts`, `LanguageContext.tsx`, `App.tsx`)**: Added EN/PL keys for bottom bar snap/overhang popovers, parametric primitive shape controls, multi-object inspector header counts, autosave recovery, and `ErrorBoundary` (717 keys per language, exact parity).

### Fixed
- **Language URL Stripping (`LanguageContext.tsx`)**: Cleaned `/pl` and `?lang=` from the browser URL bar after applying the selected language via `history.replaceState`, keeping URLs tidy while preserving saved preferences.
- **Polish Tooltip Fix (`App.tsx`)**: Corrected minor Polish tooltip copy.
- **Service Worker Navigation Caching (`public/sw.js`)**: Guarded root navigation caching so only successful (`response.ok`) responses are stored in the cache.

## [0.2.91-alpha] - 2026-12-30
### Changed
- **Bevel Too-Dense Message (`BevelSection.tsx`, `useBevelActions.ts`, `translations.ts`)**: Consolidated duplicate Bevel density error strings into a single concise `inspector.bevel.tooDense` message that displays both actual limits directly from `BEVEL_MAX_TRIANGLES` (`60k`) and `BEVEL_MAX_SHARP_SEGMENTS` (`8k`).

### Fixed
- **Text Surface Snap Preserves Rotation (`textSurfaceSnap.ts`, `ViewportCanvas.tsx`)**: Fixed dragging the text surface-snap handle so it preserves the text object's in-plane rotation (for example, 90 degrees) across mesh surfaces and the build plate instead of resetting it back to 0 degrees, and ensured curvature probing follows the rotated text axis.
- **Text Movement, Watertight Bending & Magnetic Snap Polish (`deformOps.ts`, `textShape.ts`, `textSurfaceSnap.ts`, `ViewportCanvas.tsx`, `magneticSnap.ts`, `translations.ts`, `WatertightWarningBanner.tsx`)**: Replaced T-junction triangle bisection during text bending with watertight plane slicing along X so curved text remains manifold with zero open edges, tightened symmetric curvature probing to prevent false bending near rounded corners, prioritized gizmo handles over the text-snap cube with smooth screen-offset dragging and hysteresis, eliminated internal contact triangle lines and vertex-to-vertex jumping when dragging text over subdivided surfaces, and translated remaining English labels in Polish watertight warnings.
- **3MF Export Watertight Vertex Welding & Object-Level Colors (`fileLoaders.ts`)**: Welded shared vertices in world coordinates during 3MF export (eliminating false open-edge repair warnings in Bambu Studio and OrcaSlicer), assigned each part's dominant color directly on `<object pid="1" pindex="...">` instead of painting every triangle individually, and emitted explicit `p1`/`p2`/`p3` attributes only on non-dominant triangles of genuinely multi-color meshes.
- **Lean 3MF / OBJ / GLB Import & Export Pipeline (`threemfFormat.ts`, `objFormat.ts`, `glbFormat.ts`, `importPartsHelper.ts`, `geometryOps.ts`, `projectFileActions.ts`, `App.tsx`)**: Replaced `ThreeMFLoader` with a compact pure-TypeScript 3MF parser supporting Production Extension `p:path` and Bambu/Orca `project_settings.config` / `model_settings.config` (`filament_colour`, `extruder`, `negative_part` as holes, skipping blockers/modifiers), plus per-triangle `p1`/`p2`/`p3` colors; exported grouped assemblies as 3MF `<components>` with outer group color overrides; replaced `OBJExporter` with welded color-aware OBJ export/import (`v x y z r g b`, quads/n-gons); fixed GLB double-tinting on vertex-colored meshes and added multi-part GLB/GLTF import; collapsed uniform-color imported parts to editable `obj.color` without redundant vertex color attributes and wrapped multi-part imports into assembly groups.

## [0.2.9-alpha] - 2026-12-30
### Added
- **Measure Tool Modes: Edge & Circle/Arc (`measureGeometry.ts`, `useViewportMeasure.ts`, `MeasureOverlay.tsx`, `measureTool.ts`, `TransformBar.tsx`, `ObjectsTreePanel.tsx`)**: Added **Points**, **Edge**, and **Circle Ø** sub-modes inside the Measure tool to measure straight edge lengths and fitted circle diameters / arc radii with visual highlights, prefixes in the objects tree, and unit tests (`measureGeometry.test.ts`).
- **Auto-Arrange on Build Plate (`plateArrange.ts`, `sceneHelpers.ts`, `App.tsx`, `ViewportCanvas.tsx`)**: Added an auto-arrange action tab directly next to the build plate settings icon to pack models neatly onto the plate (with unit tests in `plateArrange.test.ts`).
- **Cookieless Umami Analytics & Privacy Tab (`analytics.ts`, `analytics.test.ts`, `PrivacyTabContent.tsx`, `AboutModal.tsx`, `fontLicenses.ts`, `vercel.json`)**: Added privacy-first, cookieless usage analytics via Umami Cloud proxied through `/u/*` (tracking session duration buckets, export/import formats, deduplicated tool usage, plate presets, project saves, PWA installs, and capped error categories without cookies, IP storage, filenames, or model contents), a new EN/PL **Privacy** tab with an instant opt-out toggle and full service provider/legal notices (`Adivi Adrian Fałkowski`), and complete license notices for `Roboto` (`Apache License 2.0`), `occt-import-js` (`MIT`), and `Open CASCADE Technology (OCCT)` (`LGPL-2.1`).
- **Cancellable PDF Technical Drawing Generation (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`)**: Added cancellation support (`AbortController` and **Cancel** button) with live progress status during PDF technical drawing generation and preview.

### Changed
- **Self-Hosted Inter Font & Tightened CSP (`index.html`, `src/styles.css`, `vercel.json`, `public/sw.js`)**: Removed external Google Fonts requests and switched UI typography to the bundled local `Inter` `.ttf` files in `public/fonts/`, removed `fonts.googleapis.com` and `fonts.gstatic.com` from CSP, and excluded `/u/` from Service Worker caching.
- **About / Info Description & UI Copy Polish (`AboutModal.tsx`, `translations.ts`, `ChangelogModal.tsx`, `WatertightWarningBanner.tsx`, `BottomBar.tsx`, `README.md`, `index.html`)**: Refreshed the EN/PL app description and README with bold highlights (`**...**`), tightened Privacy copy, refined the bottom snapshot settings button icon sizing, removed em-dashes and en-dashes across user-facing copy and changelogs, and verified EN/PL translation parity (637 keys per language).

### Fixed
- **Vercel Serverless TypeScript Errors (`api/feedback.ts`)**: Added a minimal `process.env` declaration, explicitly typed the `.map((s: string) => ...)` callback so Vercel builds with zero TypeScript errors without requiring `@types/node`, and aligned the fallback email to `adrian@adivi.pl`.

## [0.2.8-alpha] - 2026-12-29
### Added
- **Technical Drawing PDF Export (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`, `technicalDrawingRenderer.ts`, `technicalDrawingSheet.ts`, `technicalDrawingPdf.ts`)**: Added technical drawing PDF export directly inside the Export modal with ISO Method E orthographic views (Front/Side/Top), isometric view, automatic/manual dimensions, title/author fields, Portrait/Landscape toggle, in-browser preview, and PDF download (with unit tests in `technicalDrawingSheet.test.ts` and `technicalDrawingPdf.test.ts`).
- **Subtle Wood & Metal Material Textures in Drawings (`technicalDrawingRenderer.ts`, `woodShader.ts`, `technicalDrawingExport.ts`)**: Exported `WOOD_NOISE_GLSL` from `woodShader.ts` and reused the exact 3D model procedural grain (`addholeWoodGrain`) and brushed-metal (`addholeBrushedMetal`) functions as a delicate transparent overlay (`smoothstep` threshold) in technical drawing views without darkening the white model surface.
- **Drawing Generation Progress Indicator (`ExportDrawingCard.tsx`, `technicalDrawingExport.ts`, `translations.ts`)**: Added live stage status (`Preparing model`, `Rendering views`, `Building PDF`), an indeterminate progress bar reusing `.addhole-progress-indeterminate`, and `yieldToMain()` pauses between heavy steps so the UI stays responsive on complex models.
- **Build Plate Bounds Helper & Overhang Refinements (`plateBounds.ts`, `woodShader.ts`, `ObjectsTreePanel.tsx`)**: Added out-of-plate detection helpers (`plateBounds.ts`, `plateBounds.test.ts`) and refined overhang visualization and objects tree display.

### Changed
- **Compact Export Modal Layout (`ExportModal.tsx`, `translations.ts`, `technicalDrawingExport.ts`)**: Placed `OBJ`, `GLB`, and `3MF` (with `PrintFriendlyBadge`) in a single 3-column row under `STL` / `STL (.zip)` with descriptions moved to tooltips, shortened the STL description to `Single mesh` / `Jedna siatka`, and removed `A4` / `_a4` from the PDF label and downloaded filename.
- **Build Plate Axis Alignment (`sceneHelpers.ts`)**: Positioned build plate X/Y/Z axis lines cleanly at `z = 0` (previously `z = 0.12`).
- **Localization (`translations.ts`)**: Added EN/PL keys for technical drawing export, progress stages, and updated export labels (607 keys per language, exact parity).

### Fixed
- **Mobile & Landscape UI Polish (`Modals`, `TopToolbar.tsx`, `useViewportBevel.ts`)**: Refined modal sizing, scrolling, and spacing for mobile and landscape viewports.
- **Test Typecheck Fix (`plateBounds.test.ts`)**: Changed mock object `type` from `"box"` to `"mesh"` and added missing `partCount: 1` so `npm run typecheck:tests` passes cleanly.

## [0.2.7-alpha] - 2026-12-28
### Added
- **Magnetic Object Snapping (`magneticSnap.ts`, `ViewportCanvas.tsx`, `PlateSettingsModal.tsx`)**: Added independent **Object snap** (toggleable separately from **Grid snap** in Build Plate Settings) that snaps models to faces, edges, centers, vertices, and the build plate (with unit tests in `magneticSnap.test.ts`).
- **Customizable Tool Order in `TransformBar` (`useTransformBarOrder.ts`)**: Added persistent drag-and-drop reordering of tools in the transform bar.
- **Deform Regions & Taper Profiles (`DeformSection.tsx`, `deformOps.ts`, `DeformAxisModeControls.tsx`)**: Added independent **Region** selectors (**Top**, **Bottom**, **Middle**, **Top and bottom**) for Taper, Twist, and Bend, plus **Linear** / **Smooth** taper profile modes (with expanded unit tests in `deformOps.test.ts`).

### Changed
- **Bevel Master Overhaul (`bevelGeometry.ts`, `bevelTopology.ts`, `useViewportBevel.ts`)**: Major upgrade to edge bevel topology extraction, descriptor resolution, miter handling, and viewport picking (with expanded unit tests in `bevelGeometry.test.ts`).
- **Modular Refactor & Worker Transfer Extraction**: Split large UI monoliths (`App.tsx`, `InspectorPanel.tsx`, `DeformSection.tsx`) into cohesive components and hooks (`LoadingOverlay`, `InstanceModals`, `InspectorHeader`, `VectorStyleSection`, `DeformAxisModeControls`, `DeformHeightControl`, `DeformParamControl`, `useTaskProgress`, `useUiTheme`, `useTransformAxisCommit`, `useInspectorAppearancePopover`, `useInspectorHollowPreview`, `usePrimitiveInspectorEdits`) and extracted shared geometry serialization into `src/three/geometryTransfer.ts`.
- **Localization (`translations.ts`)**: Added EN/PL keys for Deform regions/profiles, instance link/unlink dialogs (`InstanceModals`), vector border alignment (`Inside`/`Center`/`Outside`), and localized the `LoadingOverlay` cancel button (544 keys per language, exact parity).

### Fixed
- **Orthographic Bevel Picking & Non-Finite Guards (`useViewportBevel.ts`, `bevelGeometry.ts`, `bevelTopology.ts`)**: Fixed bevel edge visibility culling and depth checks for orthographic cameras, guarded against non-finite scaled coordinates in `extractBevelTopology()`, and returned safely when miter advancement produces non-finite values in `collapseInwardFolds()`.
- **CSG Worker Resilience (`groupCsgWorker.ts`, `groupCsg.worker.ts`)**: Added stale-worker guards in `onmessage`/`onerror`, handled `onmessageerror` with clean worker reset, wrapped `postMessage` in `try/catch` to avoid stuck queues, and included `intersect` geometry buffers in `transferables()`.
- **Autosave, Array Preview & Geometry Lifecycle**: Hardened autosave persistence (`useAutosave.ts`, `projectStorage.ts`), array preview interaction (`useViewportArrayPreview.ts`), keyboard shortcuts (`useKeyboardShortcuts.ts`), and geometry disposal/refcounting (`geometryLifecycle.ts`, `geometryLifecycle.test.ts`).

## [0.2.6-alpha] - 2026-12-26
### Added
- **Array Tool: Linear, Grid & Radial (`ArraySection`, `useViewportArrayPreview`, `arrayOps.ts`)**: Added non-destructive live 3D array preview inside the **Move & Array** tool (also accessible from the context menu **Array...** and `TransformBar`) supporting **Linear** (step/total), **Grid** (X/Y/Z gap/span with 50% alternate-row stagger), and **Radial** (radius, angle, helix step, pivot at radius or plate center `0,0`, rotate copies) modes, plus interactive 3D count pills (`−` / `+` / scroll) and drag overlays, optional **Link as instances** and **Group result** on apply, max copy cap, and dedicated Undo/Redo history for array edits (with unit tests in `arrayOps.test.ts`).
- **Responsive Overflow Menu in `TransformBar`**: Added a **More tools** overflow menu on narrow screens/panels so secondary tools stay accessible without clipping or overlapping floating sidebars.
- **Horizontal Cross-Section Lock in Curve Cut (`autoLoopCut.ts`, `useViewportOrganicCut.ts`)**: Holding `Shift` during Auto-Loop hover/slide now locks the slice plane to a horizontal world-Z cross-section (`forcedNormalLocal`).

### Changed
- **Real Simplification Progress & Indeterminate Loading Bar (`meshSimplify.ts`, `groupCsg.worker.ts`, `App.tsx`, `styles.css`)**: Replaced the simulated progress timer with exact stage-based progress reporting (`Welding vertices`, `Building quadrics`, `Indexing edges`, `Collapsing edges`, `Rebuilding mesh`, `Checking manifold`) during mesh simplification, and an animated indeterminate progress bar with stage label and elapsed time for other background operations.
- **Curve Cut Points Limit (`CurveCutSection.tsx`)**: Increased the maximum **Points** slider value from `24` to `32`.
- **Fixed 2-Decimal `StepperNumberInput` & Consistent Length Readouts**: Added a `decimals` prop with focused draft tracking and `tabular-nums` to `StepperNumberInput` across inspector sections and modals (`Bevel`, `Edge Bevel`, `Cut`, `Hollow`, `Inflate`, `Position`, `Scale`, `Primitive Dimensions`, `Snapping`, `PlateSettingsModal`, `RoundedBoxModal`, `SvgImportModal`), and formatted `CurveCutSection` / `LineCutSection` / `HollowSection` length readouts via `fmt()` to avoid rounding jitter.
- **Expanded Deform Bend Range (`±360°`) & Smarter Hybrid Slicing (`deformOps.ts`)**: Extended the Bend slider range from `±180°` to `±360°`, added `pruneUnneededPlanes()` and `sliceMeshAtPlanes()` so coarse flat regions stay cleanly sliced while dense organic areas skip unnecessary slicing (with expanded tests in `deformOps.test.ts`).
- **Tool Grouping & Inspector Clarity (`TransformBar`, `InspectorPanel`, `ContextMenu`)**: Renamed **Move** to **Move & Array** and **Rotate** to **Rotate & Mirror**, added the `measure` icon/label to the inspector header, moved **Scale** / **Rotation** out of the **Move & Array** inspector panel to keep it focused on Position & Array, and added contextual **Apply** / **Reset** buttons when an array preview is active.
- **Localization (`translations.ts`)**: Added 40 EN/PL translation keys for the Array tool, overflow menu, and context menu (525 keys each, exact parity).

### Fixed
- **Curve Cut Auto-Loop & Zero-Kerf Safety (`useViewportOrganicCut.ts`, `organicCutOps.ts`, `lineCutOps.ts`, `cutPlaneOps.ts`)**: Quantized hover hit caching (`0.5 mm`) and tightened the sharp-edge snap radius (`8 px → 4 px`) for smoother loop updates on low-poly flat faces; safeguarded `buildOrganicCutterGeometry` when `kerfMm` is `0` (`|| 0.04`); kept local bounded blade/ribbon cutters active instead of full-bbox half-space extrusions to avoid phantom opposite-side cuts on rings/arches/U-shapes (while adding reusable `intersectKeepingVoids` / half-space helpers); and increased cut-piece position precision in `applyCutPiecesToInstances` from `2` to `4` decimals.
- **Undo/Redo Shortcut Reliability (`useKeyboardShortcuts.ts`, `useUndoRedo.ts`)**: Moved `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` to a capture-phase listener with `e.code` fallback (`KeyZ` / `KeyY`) for non-Latin layouts, and tracked `lastPastTs` / `lastFutureTs` timestamps so Undo/Redo cleanly interleaves with array preview history.
- **Build Plate Texture Recovery (`sceneHelpers.ts`, `ViewportCanvas.tsx`)**: Added `configurePlateCanvasTexture()`, `refreshTextures()` on `webglcontextrestored`, a fallback for missing `CanvasRenderingContext2D.roundRect`, and explicit `renderOrder = -8` for the plate gear tab and name label.

## [0.2.5-alpha] - 2026-12-24
### Added
- **High-Poly Mesh Warning Banner (`HighPolyBanner`)**: Displays a warning when a very dense mesh is active with a one-click simplify action.
- **Autosave Storage Quota Warning (`AutosaveQuotaBanner`)**: Detects IndexedDB `QuotaExceededError` during autosave and shows an EN/PL warning banner with a one-click **Save .aho** button.
- **SEO & Social Metadata (`index.html`, `robots.txt`, `sitemap.xml`)**: Added Open Graph, Twitter Card, `canonical` and `hreflang` (`/en`, `/pl`, `x-default`) metadata, removed `maximum-scale=1.0, user-scalable=no` from the viewport tag, and added `robots.txt` and `sitemap.xml`.

### Changed
- **Faster Startup & Viewport Rendering**: Unified and deferred `manifold-3d` WASM initialization (`manifoldRuntime.ts`), lazy-loaded `opentype.js`, `STLLoader`/`STLExporter`, `fileLoaders`, `imageTo3d`, and `AddShapeModal`; disabled automatic shadow-map updates during pure camera movement; switched STEP parsing to a preallocated `Float32Array`; wrapped core UI bars/banners in `React.memo`; and merged `formatNumber.ts` into `format.ts`.
- **Material Texture Preview in Solid Mode Icon (`AppearancePopover`, `TextEditorSection`)**: The Solid appearance icon now previews active Wood and Metal material textures.
- **Unified Full-Plate Export Name (`projectFileActions.ts`)**: Changed default full-plate export filenames from `adivi_plate_all.*` to `addhole_plate_all.*`.
- **Single `.aho` Project Format**: Projects are now always saved as `.aho` (previously `.ah3d`); legacy `.adiv` / `.ah3d` / `.adivi` files still open normally. Updated EN/PL save/error strings.
- **Plane-Intersection Hollow Inset & Always-Async Worker (`hollowInset.ts`, `hollowOps.ts`, `InspectorPanel.tsx`)**: Replaced angle-weighted vertex-normal inflation in the Hollow fast path with coplanar-deduplicated plane-intersection offsetting (Jacobi minimum-norm least-squares solve) plus flipped/collapsed triangle detection so sharp corners and flat-to-curved seams maintain uniform wall thickness or fall back safely to SDF. Removed the `>= 10,000` triangle gate in `runHollowPreview` so every Hollow preview runs asynchronously in the Web Worker with progress bar and cancel button.
- **Coplanar SDF Core Simplification (`hollowOps.ts`)**: Added a single-pass `Manifold.simplify()` step with an ultra-tight coplanar tolerance (`<= 0.005 mm`, at most 2% of wall thickness) on SDF fallback cores to collapse dense flat-wall checkerboards without altering curved or thin organic walls.
- **Localized Hollow Busy Indicator & Cleaner PL Clip Label (`HollowSection.tsx`, `translations.ts`)**: Added EN/PL keys for `inspector.hollow.computing`, `inspector.hollow.computingHint`, and `inspector.hollow.cancel`, replacing hardcoded English strings in `HollowBusyIndicator`, and shortened PL `inspector.hollow.clipPreview` to `Przekrój`.

### Fixed
- **Stale Chunk Recovery (`main.tsx`)**: Added a guarded one-shot `vite:preloadError` reload handler to recover cleanly when lazy-loaded chunks change after a deployment.
- **WebGL Environment Recovery & Cleanup (`ViewportCanvas.tsx`)**: Rebuilds the `PMREMGenerator` / `RoomEnvironment` texture on `webglcontextrestored` and disposes `envTarget` cleanly on unmount.
- **Cut/Clipping Speed, Axis Snapping & Mobile Layout**: Improved clipping/cut interaction speed, axis snapping accuracy, and responsive mobile layout styling.
- **Hollow Watertightness & Manifold Validation (`hollowOps.ts`)**: Enforced `isManifoldValid()` for all fast-path cores (including primitives and beveled solids) and verified watertightness on the input solid and hollowed output via `ensureWatertightGeometry()`, preventing silently broken shells. Added unit tests in `hollowInset.test.ts` and `hollowOps.test.ts`.

### Removed
- **Framer Embed Leftovers**: Removed the unused embeddable component props (`colors`, `initialModel`, `scaleRefModel`, `svgDefaults`, `viewerDefaults`, `texts`, `embedded`, `style`) together with the `?model=`, `?name=`, `?bg=`, `?accent=` and `?accentBorder=` URL parameters and the remote model/scale-reference loaders. The `?lang=` parameter is unchanged.

### Security
- **Feedback Endpoint & Upload Hardening (`api/feedback.ts`, `vercel.json`, `fileLoaders.ts`)**: Disabled Discord mentions (`allowed_mentions`), added per-client rate limiting (5 reports / 10 min, `429` + `Retry-After`) preferring Vercel trusted IP headers (`x-real-ip` / `x-vercel-forwarded-for`), validated `Origin` and optional e-mail, added 8 s `fetch` timeouts, neutralized code fences in diagnostics, tightened CSP `connect-src`, added 3MF ZIP-bomb limits (`unzip3mfSafe`: 2 000 entries / 512 MB uncompressed), and set `crossOrigin="anonymous"` on the OCCT script tag.

### Maintenance
- Upgraded `fflate` to `0.8.x` and moved `@types/opentype.js` to `devDependencies`.

## [0.2.4] - 2026-12-22
### Changed
- **Compact Solid/Hole Toggle in Inspector Header (`InspectorPanel`, `AppearancePopover`)**: Moved the Solid/Hole switch into the inspector header bar in a compact circular layout (keeping the color popover usable even when collapsed), added a cleaner side-by-side Solid/Hole selector with separator to `AddShapeModal` (updated EN/PL `modal.add.hint`), refined the dashed `holeIcon` stroke spacing, and used the active theme `accent` color for the bake modifiers confirmation button in `App.tsx`.

### Fixed
- **False Non-Watertight Errors on Sliver Triangles (`bevelGeometry.ts`, `meshWatertight.ts`)**: Stopped dropping finite thin/sliver triangles by area *before* vertex welding in `repairGeometryForManifold()` and `cleanAndWeldGeometry()` (which could rip holes into otherwise watertight deformed/CSG meshes), and added a `force` option to `tryFastWatertightRepair()` so `buildBaseManifold()` actually runs fallback repair when Manifold rejects a topologically closed mesh (with a regression test in `meshWatertight.test.ts`).
- **Bevel Arc/Circle Radius & Chain Disambiguation (`bevelTopology.ts`)**: Used the true fitted circle/arc radius (`meanR` / `fitR`) instead of clamping with `minRadius`, and included midpoint distance in `resolveEdgeDescriptor()` to disambiguate open chains sharing endpoints (e.g. inner vs outer arcs).
- **Undo/Redo on Range Sliders (`useKeyboardShortcuts.ts`)**: Allowed `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` shortcuts while a range slider (`input[type="range"]`) is focused.
- **Deform Draft Preservation & Mobile Bevel Label Focus (`DeformSection.tsx`, `BevelValueLabel.tsx`)**: Preserved active draft input text during the same object edit session in `DeformSection`, and skipped auto-focusing `BevelValueLabel` on coarse-pointer (touch/mobile) devices so the on-screen keyboard does not pop up unexpectedly.

## [0.2.3] - 2026-12-21
### Added
- **3D Printer Build Plate Presets & Rectangular Plates (`printerPresets.ts`, `PlateSettingsModal`, `sceneHelpers.ts`)**: Added grouped **FDM** and **Resin (SLA)** printer presets alongside **Default** (`200×200 mm`), **Large** (`1×1 m`), and **Extra Large** (`10×10 m`) plates, independent **X** / **Y** plate dimensions up to `1000 cm` (`10×10 m`), grid step up to `100 cm`, and an optional vertical **printer label** rendered along the plate edge.
- **Units & Snap in Build Plate Settings**: Added **Units** (`mm`/`cm`) and **Snap** toggle/step controls inside `PlateSettingsModal` (with a visual separator above the **X/Y/Z Axis** checkboxes and `Enter` in **X/Y/Grid** applying unit/snap drafts), persisted `gridDepthCm` and `printerLabel` in `.aho`/`.adiv` project files and IndexedDB autosave, automatically scaled newly added primitives/text (`×10`) on large plates (`> 50 cm`), and extended camera far clip planes (`50000`) and max gizmo/rig scale (`60`).
- **Bevel Show/Hide All Toggle**: Added a visibility toggle button (`Hide all bevels` / `Show all bevels`) next to **Apply All** in `BevelSection`.
- **Curve Cut Surface Snapping & Loop Slide (`curveSurfaceSnap.ts`)**: Added `MeshBVH`-backed projection of resampled curve points onto the mesh surface (`onResampleCurvePoints` with unit tests in `curveSurfaceSnap.test.ts`), smoother loop sliding along curved geometry with a parallel plane-slice fallback near edges/bevels, and live `Alt` highlight on the **Loop** mode button in `CurveCutSection`.

### Changed
- **Unified Modifier Stack Actions & Terminology**: Added a bottom **Apply All** / **Reset** bar in `HollowSection`, standardized EN/PL action labels (`Accept`/`Bake` → `Apply`/`Apply All`; `Zatwierdź`/`Wypal` → `Zastosuj`/`Zastosuj wszystkie`), synced `scaleUnit` with `lengthUnit` (preserving `%`), read Bevel base geometry via `getStageInputGeometry`, and included `"Deform"` in `confirmBakeModifiersIfNeeded`.
- **Input Placeholder Styling**: Added softer translucent placeholder styling for `input`/`textarea` elements in `styles.css`.

### Fixed
- **Typed Transform & Dimension Inputs**: Removed forced grid snapping when committing exact typed values for move offset, scale, or edge length in `ViewportCanvas`.
- **Corner Dimension Callout UX**: Clicking a scale corner handle without dragging (`< 5 px`) now focuses and selects its dimension input, tabbing to the next axis selects its text, and dimension callouts use a consistent screen-space minimum offset (`34 px`) anchored to the bounding box.
- **Large Plate Gizmo Handles & Autosave Restore**: Scaled transform box face-handle outsets with the active manipulator scale (`hs`) and stopped overriding `25 cm` printer preset plates to `20 cm` on autosave restore.

## [0.2.2] - 2026-12-21
### Added
- **Curve / Organic Cut Tool (`CurveCutSection`, `useViewportOrganicCut`, `organicCutOps`)**: Added a closed-loop spline cutting mode inside the Cut tool with **Point** and **Loop** selection modes, **Auto-Loop** contour detection (`Alt+hover/click`, `Alt+Scroll` rotation in `autoLoopCut`), hard-edge snapping (`hardEdgeSnap`), draggable 3D control points, **Margin**, **Edge Bend**, **Flatness**, **Kerf**, **Points** resampling, self-intersection detection, contextual **Cut** / **Delete Cut** / **Invert** buttons in `TransformBar` (fully localized EN/PL), and curve restoration on Undo (with unit tests).
- **Async Modifier Stack Recalculation (`useAsyncHollowRecalc`)**: Editing **Deform** on a hollowed object now keeps slider dragging smooth by deferring **Hollow** recalculation to the background CSG worker, showing a bake recommendation hint on complex meshes and an error notice if recalculation fails.

### Changed
- **Unified Modifier Stack (`Bevel → Deform → Hollow`)**: Consolidated downstream evaluation in `modifierStack.ts`, preserved **Deform** state across bevel updates, added modifier bake confirmation/hints to **Inflate** and **Remesh**, and added a single-entry core cache and twist/low-poly fast-path handling in `hollowOps.ts`.
- **Transform Bar Tool Colors**: Unified toolbar button styling in `TransformBar.tsx` using `SPECIAL_TOOL_COLOR` and `MEASURE_COLOR_CSS`.
- **Wireframe Triangle Count Tooltip**: Added the selected mesh triangle count to the wireframe toggle button tooltip in `BottomBar.tsx`.

### Fixed
- **Concave Bevel Overhangs & Clipping**: Added coplanar face-extent clip planes and ribbon clipping in `bevelTopology.ts` and `bevelGeometry.ts` so oversized concave fillets and chamfers trim flush with adjacent wall tops and shelf edges (with new unit tests in `bevelGeometry.test.ts`).
- **Bevel Mode Empty-Space Interaction**: Clicking outside bevel edges in Bevel mode now falls through cleanly to normal selection (including Shift/marquee), dragging, and orbit controls; hid transform rig/gizmos while in Curve Cut mode.
- **X-Ray Transparency Update**: Set `mat.needsUpdate = true` when switching an object's material into X-ray transparency mode in `sceneHelpers.ts`.
- **Hollow Self-Reference Guard**: Guarded `buildCavityGeometry` in `hollowCavity.ts` against returning a cached cavity when `hollowed === base`.

## [0.2.1] - 2026-12-18
### Changed
- **Unified Segmented Stepper Inputs**: Standardized large `−` / `+` stepper buttons across all spacious inspector and modal fields (`BevelSection`, `EdgeBevelSection`, `HollowSection`, `RemeshAndMeshSection` for `Remesh` & `Clay Polish`, `PrimitiveDimensionsSection`, `TextControls`, `InflateSection`, `DeformSection`, and `RoundedBoxModal`) to share the `.adivi-stepper-input--segmented` / `.adivi-stepper-btn` styles with consistent hover, active, and disabled states and square inner input corners (`border-radius: 0`).
- **Print-Friendly Nozzle Icon Alignment**: Slightly shifted the nozzle path upward in `PrintFriendlyBadge` for better vertical alignment.

### Fixed
- **Cylinder & Arch Bevel Seam Artifacts**: Replaced `Shape.absarc()` with explicit polygon/arc sampling and added `stripDegenerateTriangles` in `primitives.ts` to eliminate duplicate seam vertices, degenerate triangles, non-manifold edges, and visible bevel creases on chamfered/filleted cylinders and arches (with unit tests in `primitives.test.ts`).

## [0.2.0] - 2026-12-18
### Added
- **Non-Destructive Edge Bevel (`Chamfer` & `Fillet`)**: Added a multi-set edge bevel modifier (`BevelSection`, `useViewportBevel`, `bevelTopology`, `bevelGeometry`) with `Chamfer` and `Fillet` profiles, `Edge` / `Chain` / `Loop` selection scopes, an interactive 3D drag handle with live ribbon preview, Web Worker evaluation, and full persistence in Undo/Redo and `.aho`/`.adiv` project files.
- **3D-Print Friendly Chamfer Badge**: Added the nozzle `Easy for 3D printing` badge next to `Chamfer` controls in `BevelSection`, `EdgeBevelSection`, and `RoundedBoxModal`.
- **Instance Sync & Group Improvements**: Added `instanceSync` support and improved Cut / transform behavior inside groups.

### Changed
- **Bevel Set Highlighting & Polish Tooltip**: Edge hover/selection highlights now immediately reflect the currently selected bevel set's color (even when the set is empty), and updated the Polish `printFriendly` tooltip to `Łatwe do druku 3D`.

### Fixed
- **Bevel Set Preview Flicker**: Restricted live bevel ribbon/outline visibility to the active set only and cached per-set overlay geometries in `useViewportBevel` so editing one set no longer causes other sets to flicker.

## [0.1.97] - 2026-12-17
### Added
- **Expanded 3D Text Font Library & Custom Font Import**: Added new 3D-print-oriented and Polish typefaces (including `Bead`, `Cyrulik`, `Zakład`, `Bona Nova`, `Brygada 1918`, `Signika`, `Anton`, `Pacifico`, `Baloo 2`, `Bungee`, `Bebas Neue`, `Orbitron`, `Overpass`, `Roboto`, and additional Regular/Bold/Black weights), custom `.ttf`/`.otf`/`.woff` font import, and informative font-list badges (`Designed for 3D printing`, `Easy for 3D printing`, `Polish typeface`, `Stencil`).

### Changed
- **Font Picker Preview**: Enlarged font preview labels (`17 px`, `38 px` row height, `380 px` max menu height) in `TextFontPicker` so decorative fonts like `Zakład` remain legible.
- **Simplified Bead Font Controls**: Replaced the 12-button `Bead` preset + 3×3 variant grid in `TextEditorSection` with two 3-button rows (**0.42 mm line presets** `S · 5.6 mm` / `M · 7.2 mm` / `L · 10.0 mm` and **Style** `Raised` / `Cut-in` / `Open`) with explanatory tooltips.
- **Font Badges & Localization**: Added the `Easy for 3D printing` badge to `Pacifico`, updated the `printFriendly` tooltip text, and localized the Polish typeface and Stencil badge tooltips.

## [0.1.96] - 2026-12-17
### Added
- **Interactive Changelog Modal**: Clicking the app version (`v0.1.96`) on the welcome screen now opens `ChangelogModal` with the latest release expanded at the top, older releases grouped by date and collapsed by default, and full Polish translation (`CHANGELOG.pl.md`).
- **Welcome Screen Language Flag**: Added a compact clickable target-language flag (`16×11` SVG) next to the version number on the welcome screen to switch between Polish and English.

### Changed
- **Welcome Screen Branding & Greeting**: Restored the **Addhole** title in Polish mode (replacing `DziurCAD`), replaced `Polish DziurCAD` with the clickable app version, and updated the Polish `TypewriterGreeting` animation to `Cho` → delete → `*holernie praktyczny!`.

## [0.1.95] - 2026-12-15
### Added
- **Cut Tool (`Delete Cut` & Toolbar Shortcuts)**: Added a **Delete Cut** action in `CutSection.tsx` (and contextual **Cut** / **Delete Cut** buttons under `TransformBar.tsx` when `cut` mode is active). Hovering **Delete Cut** previews the removed upper part (`Part A`) in the semi-transparent pastel-red **Hole** style, and clicking it removes `Part A` while keeping the `cut` tool active and the cutting plane at the cut position.

### Fixed
- **Cut Plane Position Formatting**: Fixed `Z (mm/cm)` and `Z (%)` inputs in `CutSection.tsx` to always format with two decimal places (`XX.XX`) so values no longer jump width while scrolling.
- **Cut Preview Z-Fighting**: Removed the redundant stencil cap on `sideBMesh` and hid `Part A` when no geometry lies above `planeA`, eliminating coplanar flickering/speckling after `Delete Cut`.

## [0.1.94] - 2026-12-15
### Changed
- **Transform Bar**: Swapped the positions of the **Flip** (`Odbij`) and **Mirror** (`Lustro`) button groups in `TransformBar.tsx` so **Flip** appears first.

## [0.1.93] - 2026-12-14
### Added
- **Welcome Screen Typewriter Greeting**: Added `TypewriterGreeting` animation (`Hello, as` → `Hello, Addhole!`) under the logo on the empty-scene welcome card.
- **Hover Feedback & External Links**: Added subtle background hover brightening to the welcome drop box and `AddShapeModal` buttons, made the Author card in `AboutModal` link to `https://www.adivi.pl/`, and added an `Adivi Studio` link under `Info` in the main menu.

### Changed
- **Welcome Screen & About Modal**: Enlarged and unified the welcome screen logo/typography (`clamp` sizing, monospace subtitle/formats, minimum card width) and added Polish translations for the `AboutModal` description.

## [0.1.92] - 2026-12-14
### Fixed
- **Measure Dimension Translation**: Fixed unit mismatch (`cm` vs `mm`) and Euler rotation order (`ZYX`) in `handleScaleMeasurement` and `onScaleByFactor` when editing a measurement between two different objects or groups, so typing a target distance translates the selected object/group accurately instead of jumping or scaling incorrectly.

## [0.1.91] - 2026-12-14
### Changed
- **Code Splitting & Modularity**: Configured Vite `manualChunks` (`vendor-react`, `vendor-three`, `vendor-three-bvh`, `vendor-manifold`, `vendor-formats`), reducing the main app bundle from ~1.7 MB to ~587 kB. Split `Modals.tsx` into `src/components/modals/`, extracted `ObjectsTreePanel.tsx` from `TopToolbar.tsx`, extracted `viewportSceneHelpers.ts` and `TransformAxisValueLabel.tsx` from `ViewportCanvas.tsx`, and extracted `appHelpers.ts` and `alignHelpers.ts` from `App.tsx`.
- **Loading Overlay**: Added a `180 ms` reveal delay before showing the full-screen loading overlay so fast operations (like Unify/Group on simple shapes) no longer flash the screen.
- **Measure & Groups**: Grouped assemblies now expose a single unified set of center/face snap points (`collectMeasureKeyPointTargets`) and keep saved measurement endpoints attached to the group when moving or unifying (`handleUnifyGroup`).

### Fixed
- **Align Guides & Rails**: Computed align bounding boxes from actual mesh geometry (`computeMeasureMeshBox`) instead of selection corner brackets, lifted horizontal rails slightly above the build plate (`0.25 mm`), removed redundant per-object align connector lines, and made align guides opaque (`transparent: false`) with proper depth testing.
- **Unit Tests**: Added lossless `uv` attribute support to `compactIndexedGeometry` and switched `tests/hardEdgeUnshrink.test.mjs` to Vitest so all 5 test suites (16 tests) pass.

## [0.1.90] - 2026-12-14
### Added
- **Deform Tool**: Added non-destructive mesh deformation (`DeformSection`, `deformOps.ts`, and unit tests) to the inspector.
- **Polish Localization (i18n)**: Added `LanguageContext` and Polish/English translation tables across the toolbar, inspector, modals, and overlays.
- **Align & Distribute V2**: Added interactive viewport alignment & distribution overlay (`AlignOverlay.tsx`) and expanded `AlignSection` controls.
- **Measure Enhancements**: Added multi-measure support, two-object measurement, center-point snapping, and measure dot indicators.
- **Multi-Select & Multi-Hole**: Added `Shift + Select` multi-object selection and multi-hole support.

### Changed
- **Toolbar & Inspector**: Reordered tool sections, hid redundant Align controls inside Transform mode, and refined `TransformBar` and `BottomBar`.
- **Instance Materials**: Added per-instance material support and improved instance synchronization.

### Fixed
- Fixed group material propagation (`Group Material Fix`), Lock Proportions button color state, and camera behavior when moving during Measure mode.

## [0.1.81] - 2026-12-14
### Changed
- **3MF Import**: Sped up 3MF parsing by eliminating redundant archive unzips and full-XML DOM parses, pre-allocating `Float32Array` buffers, and replacing per-vertex `groups.find()` lookups with $O(V + G)$ group color assignment.
- **Import Progress & Cancel**: Added progress bar updates and a **Cancel** button (`AbortController`) for long-running file imports in `handleImportFiles` and `handleImportRefModel`.

### Fixed
- Fixed TypeScript build errors in `src/App.tsx` (undefined `group` references in group/SVG color checks, `Vec3` `x`/`y`/`z` property access in instance linking, and removed unused `onLinkInstances`/`onRequestUnlinkInstance` props on `InspectorPanel`).

## [0.1.80] - 2026-12-12
### Fixed
- Undo/Redo (`Ctrl+Z` / `Ctrl+Y`) now immediately updates object transforms in the 3D viewport instead of keeping stale interactive transform state until the next edit.
- Rotation inputs in the Transform inspector now update the viewport in real time as you type or step values, matching Position and Scale.
- Viewport rotation gizmo now uses full quaternion composition for `x`/`y`/`z` Euler angles and no longer snaps object position to the grid during rotation.

## [0.1.79] - 2026-12-11
### Changed
- Hollow tool now shows a prominent busy card directly under the thickness slider (spinner, animated progress bar, elapsed seconds) while a dense mesh is computed in the background worker.

## [0.1.78] - 2026-12-11
### Changed
- Offloaded `Hollow` preview computation for dense meshes (>= 10k triangles) to the background `groupCsg.worker` Web Worker with automatic cancellation of superseded jobs so the UI stays responsive.
- Show the `Loading...` overlay immediately on 3D file drop/selection before `file.arrayBuffer()` and mesh parsing begin, preventing duplicate drops.

## [0.1.77] - 2026-12-11
### Changed
- Accelerated 3D raycasting (`Measure`, `Lay on Face`, selection, context picking) with lazy indirect `MeshBVH` trees (`three-mesh-bvh`) and `firstHitOnly` traversal for dense meshes.
- Switched Undo/Redo snapshots and inspector mesh-op restore states to reference-counted `BufferGeometry` sharing (Copy-on-Write) instead of cloning vertex buffers on every click/edit, and fixed unused drag snapshot disposal on stationary clicks.
- Replaced linear per-vertex scans in `lowestSolidWorldZ` and `applyLayOnFace` with exact `O(1)` bounding-box and `O(log N)` BVH branch-and-bound queries, and cached bounding boxes via `ensureBoundingBox`.
- Added lossless bit-exact `Float32` vertex indexing on STL/3MF/STEP/project loads (~3x smaller VRAM footprint and ~6x fewer GPU vertex shader invocations under `flatShading`) alongside typed-array topology caches for `Lay on Face` coplanar patches, `partCount`, and `bed_contact`.
- Tightened `ViewportCanvas` on-demand rendering to skip redundant WebGL redraws and pointer-up raycasts when 3D hover visuals do not change.
- Implemented incremental IndexedDB autosave keyed by `geometry.uuid` with `requestIdleCallback` scheduling so transform/appearance edits persist lightweight manifests without re-copying mesh buffers.

## [0.1.76] - 2026-12-11
### Added
- Added **Retopology** (`Retopo`) tool in the Inflate & Remesh panel with 5 density levels (1-5) and reset support, rebuilding surface triangles evenly while preserving sharp edges.

## [0.1.75] - 2026-12-11
### Changed
- Moved the initial viewport camera closer to the build plate on startup.

## [0.1.74] - 2026-12-11
### Changed
- Extracted `geometryUtils.ts` (`normalizeBottomCenter`, `sealCoincidentVertices`, `baseDimCmFromGeometry`, `cloneGeometryWithScale`) from `geometryOps.ts` with re-exports.

## [0.1.73] - 2026-12-11
### Changed
- Extracted `GroupMiniatureDots` from `TopToolbar.tsx` into `src/components/toolbar/GroupMiniatureDots.tsx`.

## [0.1.72] - 2026-12-11
### Changed
- Extracted `viewportHelpers` and `CalloutOverlays` (`CornerDimensionCallout`, `dimensionArrow`, overlay event guards) from `ViewportCanvas.tsx` into `src/components/viewport/`.

## [0.1.71] - 2026-12-11
### Changed
- Extracted main inspector tool sections (`AlignSection`, `ScaleSection`, `PositionSection`, `RotationSection`, `EdgeBevelSection`, `PrimitiveDimensionsSection`, `InflateSection`, `HollowSection`, `RemeshAndMeshSection`, `SnappingSection`) into `src/components/inspector/`.

## [0.1.70] - 2026-12-11
### Changed
- Extracted `TextControls` (`TextMmField`, `TextFontPicker`) and `meshOpRestore` helpers from `InspectorPanel.tsx` into `src/components/inspector/`.

## [0.1.69] - 2026-12-11
### Changed
- Extracted `useUndoRedo` and `useKeyboardShortcuts` hooks from `App.tsx` into `src/hooks/`.

## [0.1.68] - 2026-12-11
### Added
- Configured Vitest (`npm test`, `npm run test:watch`) and added initial unit tests for `geometryLifecycle`.

## [0.1.67] - 2026-12-11
### Added
- Initialized `CHANGELOG.md`.
