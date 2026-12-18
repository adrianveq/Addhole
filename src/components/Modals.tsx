import * as React from "react"
import {
  BevelMode,
  ConfirmDialogState,
  LengthUnit,
  PlateAxisVisibility,
  PrimitiveKind,
  SnapAction,
  SvgModalState,
} from "../types/editor"
import { AboutModal } from "./modals/AboutModal"
import { ChangelogModal } from "./modals/ChangelogModal"
import { AddShapeModal } from "./modals/AddShapeModal"
import { RoundedBoxModal } from "./modals/RoundedBoxModal"
import { SnapshotModal } from "./modals/SnapshotModal"
import { PlateSettingsModal } from "./modals/PlateSettingsModal"
import { ConfirmModal } from "./modals/ConfirmModal"
import { SvgImportModal } from "./modals/SvgImportModal"

export function EditorModals({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  aboutModalOpen,
  setAboutModalOpen,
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
  plateStepText,
  setPlateStepText,
  plateAxes,
  setPlateAxes,
  applyPlateSettings,
  confirmDialog,
  setConfirmDialog,
  svgModal,
  setSvgModal,
  confirmSvgImport,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  aboutModalOpen: boolean
  setAboutModalOpen: React.Dispatch<React.SetStateAction<boolean>>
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
  plateStepText: string
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  applyPlateSettings: () => void
  confirmDialog: ConfirmDialogState | null
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>
  svgModal: SvgModalState | null
  setSvgModal: React.Dispatch<React.SetStateAction<SvgModalState | null>>
  confirmSvgImport: () => void
}) {
  return (
    <>
      {aboutModalOpen && (
        <AboutModal
          glass={glass}
          radius={radius}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          onClose={() => setAboutModalOpen(false)}
          onOpenChangelog={() => {
            setAboutModalOpen(false)
            setChangelogModalOpen(true)
          }}
        />
      )}

      {changelogModalOpen && (
        <ChangelogModal
          glass={glass}
          radius={radius}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          onClose={() => setChangelogModalOpen(false)}
        />
      )}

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

      {roundedBoxModalOpen && (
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
      )}

      {snapshotModalOpen && (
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
      )}

      {plateSettingsOpen && (
        <PlateSettingsModal
          glass={glass}
          radius={radius}
          rSm={rSm}
          accent={accent}
          onClose={() => setPlateSettingsOpen(false)}
          plateSizeText={plateSizeText}
          setPlateSizeText={setPlateSizeText}
          plateStepText={plateStepText}
          setPlateStepText={setPlateStepText}
          plateAxes={plateAxes}
          setPlateAxes={setPlateAxes}
          applyPlateSettings={applyPlateSettings}
        />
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
      )}
    </>
  )
}
