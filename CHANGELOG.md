# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
