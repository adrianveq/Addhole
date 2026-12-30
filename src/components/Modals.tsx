import * as React from "react"
import {
  BevelMode,
  ConfirmDialogState,
  LengthUnit,
  PlateAxisVisibility,
  PrimitiveKind,
  SavedMeasurement,
  SnapAction,
  SvgModalState,
} from "../types/editor"
import { ConfirmModal } from "./modals/ConfirmModal"
import type { ExportFormat } from "../utils/exportVolume"
import type { ExportPartItem } from "../utils/projectFileActions"

const ExportModal = React.lazy(() =>
  import("./modals/ExportModal").then((m) => ({ default: m.ExportModal }))
)

const AddShapeModal = React.lazy(() =>
  import("./modals/AddShapeModal").then((m) => ({ default: m.AddShapeModal }))
)

const AboutModal = React.lazy(() =>
  import("./modals/AboutModal").then((m) => ({ default: m.AboutModal }))
)
const ShortcutsModal = React.lazy(() =>
  import("./modals/ShortcutsModal").then((m) => ({ default: m.ShortcutsModal }))
)
const RoundedBoxModal = React.lazy(() =>
  import("./modals/RoundedBoxModal").then((m) => ({ default: m.RoundedBoxModal }))
)
const SnapshotModal = React.lazy(() =>
  import("./modals/SnapshotModal").then((m) => ({ default: m.SnapshotModal }))
)
const PlateSettingsModal = React.lazy(() =>
  import("./modals/PlateSettingsModal").then((m) => ({ default: m.PlateSettingsModal }))
)
const SvgImportModal = React.lazy(() =>
  import("./modals/SvgImportModal").then((m) => ({ default: m.SvgImportModal }))
)

export function EditorModals({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  aboutModalOpen,
  setAboutModalOpen,
  shortcutsModalOpen,
  setShortcutsModalOpen,
  changelogModalOpen,
  setChangelogModalOpen,
  addMenuOpen,
  setAddMenuOpen,
  handleAddPrimitive,
  onPrimitiveDragStart,
  onPrimitiveDragMove,
  onPrimitiveDragEnd,
  onPrimitiveDragCancel,
  onTriggerFileInput,
  onTriggerSvgInput,
  roundedBoxModalOpen,
  setRoundedBoxModalOpen,
  rbDimCm,
  setRbDimCm,
  rbLockProp,
  setRbLockProp,
  bevelRadiusMm,
  setBevelRadiusMm,
  bevelMode,
  setBevelMode,
  confirmAddRoundedBox,
  snapshotModalOpen,
  setSnapshotModalOpen,
  snapIncludeModel,
  setSnapIncludeModel,
  snapIncludePlate,
  setSnapIncludePlate,
  snapIncludeBg,
  setSnapIncludeBg,
  snapAction,
  setSnapAction,
  plateSettingsOpen,
  setPlateSettingsOpen,
  plateSizeText,
  setPlateSizeText,
  plateDepthText,
  setPlateDepthText,
  plateStepText,
  setPlateStepText,
  platePrinterLabel,
  setPlatePrinterLabel,
  plateAxes,
  setPlateAxes,
  setLengthUnit,
  snapEnabled,
  setSnapEnabled,
  objectSnapEnabled,
  setObjectSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  showOverhangs,
  setShowOverhangs,
  overhangAngleDeg,
  setOverhangAngleDeg,
  applyPlateSettings,
  confirmDialog,
  setConfirmDialog,
  svgModal,
  setSvgModal,
  confirmSvgImport,
  exportModalOpen,
  setExportModalOpen,
  objects,
  selectedIds,
  assemblyCsgCacheRef,
  getExportRoots,
  measurements,
  plateName,
  buildDrawingPartsTask,
  onConfirmExport,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  aboutModalOpen: boolean
  setAboutModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  shortcutsModalOpen: boolean
  setShortcutsModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  changelogModalOpen: boolean
  setChangelogModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  addMenuOpen: boolean
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  handleAddPrimitive: (
    kind: PrimitiveKind,
    label: string,
    position?: { x: number; y: number; z: number },
    isHole?: boolean
  ) => void
  onPrimitiveDragStart: (
    kind: PrimitiveKind,
    x: number,
    y: number,
    isHole: boolean
  ) => void
  onPrimitiveDragMove: (x: number, y: number) => void
  onPrimitiveDragEnd: (
    kind: PrimitiveKind,
    x: number,
    y: number,
    isHole: boolean
  ) => void
  onPrimitiveDragCancel: () => void
  onTriggerFileInput: () => void
  onTriggerSvgInput: () => void
  onAddVector: () => void
  roundedBoxModalOpen: boolean
  setRoundedBoxModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  rbDimCm: { x: string; y: string; z: string }
  setRbDimCm: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  rbLockProp: boolean
  setRbLockProp: React.Dispatch<React.SetStateAction<boolean>>
  bevelRadiusMm: number
  setBevelRadiusMm: React.Dispatch<React.SetStateAction<number>>
  bevelMode: BevelMode
  setBevelMode: React.Dispatch<React.SetStateAction<BevelMode>>
  confirmAddRoundedBox: () => void
  snapshotModalOpen: boolean
  setSnapshotModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeModel: boolean
  setSnapIncludeModel: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludePlate: boolean
  setSnapIncludePlate: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeBg: boolean
  setSnapIncludeBg: React.Dispatch<React.SetStateAction<boolean>>
  snapAction: SnapAction
  setSnapAction: React.Dispatch<React.SetStateAction<SnapAction>>
  plateSettingsOpen: boolean
  setPlateSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>
  plateSizeText: string
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  plateDepthText: string
  setPlateDepthText: React.Dispatch<React.SetStateAction<string>>
  plateStepText: string
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  platePrinterLabel: string
  setPlatePrinterLabel: React.Dispatch<React.SetStateAction<string>>
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  setLengthUnit: React.Dispatch<React.SetStateAction<import("../types/editor").LengthUnit>>
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  objectSnapEnabled: boolean
  setObjectSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  showOverhangs: boolean
  setShowOverhangs: React.Dispatch<React.SetStateAction<boolean>>
  overhangAngleDeg: number
  setOverhangAngleDeg: React.Dispatch<React.SetStateAction<number>>
  applyPlateSettings: () => void
  confirmDialog: ConfirmDialogState | null
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>
  svgModal: SvgModalState | null
  setSvgModal: React.Dispatch<React.SetStateAction<SvgModalState | null>>
  confirmSvgImport: () => void
  exportModalOpen: boolean
  setExportModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  objects: import("../types/editor").SceneObject[]
  selectedIds: string[]
  assemblyCsgCacheRef: React.MutableRefObject<
    Map<
      string,
      {
        sig: string
        geometry: import("three").BufferGeometry
        partCount: number
      }
    >
  >
  getExportRoots: (selectedOnly: boolean) => import("../types/editor").SceneObject[]
  measurements: SavedMeasurement[]
  plateName: string
  buildDrawingPartsTask: (rootIds: string[]) => {
    promise: Promise<ExportPartItem[]>
    cancel: () => void
  }
  onConfirmExport: (format: ExportFormat, scope: "selected" | "all") => void
}) {
  const [hasOpenedAddMenu, setHasOpenedAddMenu] = React.useState(addMenuOpen)
  React.useEffect(() => {
    if (addMenuOpen) setHasOpenedAddMenu(true)
  }, [addMenuOpen])

  return (
    <>
      {(aboutModalOpen || changelogModalOpen) && (
        <React.Suspense fallback={null}>
          <AboutModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            initialTab={changelogModalOpen ? "changelog" : "info"}
            onClose={() => {
              setAboutModalOpen(false)
              setChangelogModalOpen(false)
            }}
          />
        </React.Suspense>
      )}

      {shortcutsModalOpen && (
        <React.Suspense fallback={null}>
          <ShortcutsModal
            glass={glass}
            radius={radius}
            accentBorder={accentBorder}
            onClose={() => setShortcutsModalOpen(false)}
          />
        </React.Suspense>
      )}

      {hasOpenedAddMenu && (
        <React.Suspense fallback={null}>
          <AddShapeModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accentBorder={accentBorder}
            addMenuOpen={addMenuOpen}
            setAddMenuOpen={setAddMenuOpen}
            handleAddPrimitive={handleAddPrimitive}
            onPrimitiveDragStart={onPrimitiveDragStart}
            onPrimitiveDragMove={onPrimitiveDragMove}
            onPrimitiveDragEnd={onPrimitiveDragEnd}
            onPrimitiveDragCancel={onPrimitiveDragCancel}
            onTriggerFileInput={onTriggerFileInput}
            onTriggerSvgInput={onTriggerSvgInput}
          />
        </React.Suspense>
      )}

      {roundedBoxModalOpen && (
        <React.Suspense fallback={null}>
          <RoundedBoxModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            lengthUnit={lengthUnit}
            onClose={() => setRoundedBoxModalOpen(false)}
            rbDimCm={rbDimCm}
            setRbDimCm={setRbDimCm}
            rbLockProp={rbLockProp}
            setRbLockProp={setRbLockProp}
            bevelRadiusMm={bevelRadiusMm}
            setBevelRadiusMm={setBevelRadiusMm}
            bevelMode={bevelMode}
            setBevelMode={setBevelMode}
            confirmAddRoundedBox={confirmAddRoundedBox}
          />
        </React.Suspense>
      )}

      {snapshotModalOpen && (
        <React.Suspense fallback={null}>
          <SnapshotModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            onClose={() => setSnapshotModalOpen(false)}
            snapIncludeModel={snapIncludeModel}
            setSnapIncludeModel={setSnapIncludeModel}
            snapIncludePlate={snapIncludePlate}
            setSnapIncludePlate={setSnapIncludePlate}
            snapIncludeBg={snapIncludeBg}
            setSnapIncludeBg={setSnapIncludeBg}
            snapAction={snapAction}
            setSnapAction={setSnapAction}
          />
        </React.Suspense>
      )}

      {plateSettingsOpen && (
        <React.Suspense fallback={null}>
          <PlateSettingsModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            onClose={() => setPlateSettingsOpen(false)}
            plateSizeText={plateSizeText}
            setPlateSizeText={setPlateSizeText}
            plateDepthText={plateDepthText}
            setPlateDepthText={setPlateDepthText}
            plateStepText={plateStepText}
            setPlateStepText={setPlateStepText}
            platePrinterLabel={platePrinterLabel}
            setPlatePrinterLabel={setPlatePrinterLabel}
            plateAxes={plateAxes}
            setPlateAxes={setPlateAxes}
            lengthUnit={lengthUnit}
            setLengthUnit={setLengthUnit}
            snapEnabled={snapEnabled}
            setSnapEnabled={setSnapEnabled}
            objectSnapEnabled={objectSnapEnabled}
            setObjectSnapEnabled={setObjectSnapEnabled}
            snapStepMm={snapStepMm}
            setSnapStepMm={setSnapStepMm}
            showOverhangs={showOverhangs}
            setShowOverhangs={setShowOverhangs}
            overhangAngleDeg={overhangAngleDeg}
            setOverhangAngleDeg={setOverhangAngleDeg}
            applyPlateSettings={applyPlateSettings}
          />
        </React.Suspense>
      )}

      {confirmDialog && (
        <ConfirmModal
          glass={glass}
          radius={radius}
          rSm={rSm}
          confirmDialog={confirmDialog}
          onClose={() => {
            confirmDialog.onCancel?.()
            setConfirmDialog(null)
          }}
        />
      )}

      {svgModal && (
        <React.Suspense fallback={null}>
          <SvgImportModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            lengthUnit={lengthUnit}
            svgModal={svgModal}
            setSvgModal={setSvgModal}
            confirmSvgImport={confirmSvgImport}
          />
        </React.Suspense>
      )}

      {exportModalOpen && (
        <React.Suspense fallback={null}>
          <ExportModal
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            objects={objects}
            selectedIds={selectedIds}
            assemblyCsgCacheRef={assemblyCsgCacheRef}
            getExportRoots={getExportRoots}
            measurements={measurements}
            lengthUnit={lengthUnit}
            plateName={plateName}
            buildDrawingPartsTask={buildDrawingPartsTask}
            onClose={() => setExportModalOpen(false)}
            onConfirmExport={onConfirmExport}
          />
        </React.Suspense>
      )}
    </>
  )
}
