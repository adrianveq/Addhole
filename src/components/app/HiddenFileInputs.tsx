import * as React from "react"

export interface HiddenFileInputsProps {
  fileInputRef: React.RefObject<HTMLInputElement>
  replaceFileInputRef: React.RefObject<HTMLInputElement>
  svgInputRef: React.RefObject<HTMLInputElement>
  refModelInputRef: React.RefObject<HTMLInputElement>
  handleFiles: (files: FileList) => void | Promise<void>
  handleReplaceModelFile: (file: File) => void | Promise<void>
  handleImportRefModel: (file: File) => void | Promise<void>
}

export function HiddenFileInputs({
  fileInputRef,
  replaceFileInputRef,
  svgInputRef,
  refModelInputRef,
  handleFiles,
  handleReplaceModelFile,
  handleImportRefModel,
}: HiddenFileInputsProps) {
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => {
          if (e.target.files?.length) handleFiles(e.target.files)
          e.target.value = ""
        }}
        style={{ display: "none" }}
      />
      <input
        ref={replaceFileInputRef}
        type="file"
        accept=".stl,.3mf,.obj,.glb,.gltf,.step,.stp,.STL,.3MF,.OBJ,.GLB,.GLTF,.STEP,.STP"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) handleReplaceModelFile(file)
          e.target.value = ""
        }}
        style={{ display: "none" }}
      />
      <input
        ref={svgInputRef}
        type="file"
        accept="image/*,.svg,.SVG"
        onChange={(e) => {
          if (e.target.files?.length) handleFiles(e.target.files)
          e.target.value = ""
        }}
        style={{ display: "none" }}
      />
      <input
        ref={refModelInputRef}
        type="file"
        accept=".stl,.STL,.3mf,.3MF,.obj,.OBJ,.glb,.GLB,.gltf,.GLTF,.step,.STEP,.stp,.STP"
        onChange={(e) => {
          if (e.target.files?.[0]) handleImportRefModel(e.target.files[0])
          e.target.value = ""
        }}
        style={{ display: "none" }}
      />
    </>
  )
}
