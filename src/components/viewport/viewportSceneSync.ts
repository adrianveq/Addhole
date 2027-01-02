import * as React from "react"
import * as THREE from "three"
import { isTextSceneObject, type CutPlaneState, type CutToolMode, type SceneControllerHandle, type SceneObject, type ToolMode } from "../../types/editor"
import { resolveSoloVisibility, type SoloMode } from "../../hooks/useSoloMode"
import { applyLiveClipPreview } from "../../three/clippingPreview"
import { buildCavityEdgesGeometry } from "../../three/cavityMaterial"
import { cutPlaneQuaternion } from "../../three/cutPlaneOps"
import { computeMinWorldZForGeometry } from "../../three/meshBvh"
import {
  applySceneObjectMeshAppearance,
  buildBottomContactGeometry,
  resolveSceneObjectOpacity,
} from "../../three/sceneHelpers"
import { releaseGeometry, retainGeometry } from "../../utils/geometryLifecycle"
import {
  computeToolFocusDimmedIds,
  computeViewportGhostIds,
  isDescendantOfFolder,
  pickObjectsForSceneSync,
} from "../../utils/objectGroups"
import {
  buildQuadWireframeGeometry,
  reconcileNestedAssemblyPreviews,
  refreshAssemblyAppearanceInScene,
  syncSelectionBracketsInScene,
} from "./viewportSceneHelpers"
import type { TransformBoxRig } from "../../three/transformBoxRig"
import type { buildModeGizmo } from "../../three/gizmo"

export interface SyncSceneHandle extends SceneControllerHandle {
  gizmoCtrl: ReturnType<typeof buildModeGizmo>
  transformRig: TransformBoxRig
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
}

export interface SyncSceneParams {
  st: SyncSceneHandle
  objectsRef: React.MutableRefObject<SceneObject[]>
  selectedIds: string[]
  currentFolderId: string | null
  editingVectorId: string | null | undefined
  soloIds: string[] | null | undefined
  soloMode: SoloMode | undefined
  showWireframe: boolean
  showQuads: boolean
  toolMode: ToolMode
  cutToolMode: CutToolMode
  accentBorder: string
  bracketGeometryCache: React.MutableRefObject<Map<string, THREE.BufferGeometry>>
  assemblyCsgCacheRef: React.MutableRefObject<
    Map<string, { sig: string; geometry: THREE.BufferGeometry; partCount: number }>
  >
  mirrorPreviewRef: React.MutableRefObject<unknown>
  planeConnectorEditActiveRef: React.MutableRefObject<boolean>
  syncBevelOverlayMatrix: () => void
  syncArrayPreview: () => void
  onRequestAssemblyCsg: (
    groupId: string,
    options?: { quiet?: boolean }
  ) => void
  requestViewportRender: () => void
  cutPlaneState?: CutPlaneState | null
}

/**
 * Reconciles Three.js scene meshes, assembly CSG previews, overlays (cavity,
 * wireframe, bed contact, selection brackets), transform rig, and gizmo pose
 * against the latest `SceneObject[]` snapshot.
 */
export function syncSceneMeshesAndOverlays({
  st,
  objectsRef,
  selectedIds,
  currentFolderId,
  editingVectorId,
  soloIds,
  soloMode,
  showWireframe,
  showQuads,
  toolMode,
  cutToolMode,
  accentBorder,
  bracketGeometryCache,
  assemblyCsgCacheRef,
  mirrorPreviewRef,
  planeConnectorEditActiveRef,
  syncBevelOverlayMatrix,
  syncArrayPreview,
  onRequestAssemblyCsg,
  requestViewportRender,
}: SyncSceneParams): void {
  st.selectedIds = selectedIds
  const propsObjects = objectsRef.current
  const objectsToSync = pickObjectsForSceneSync(propsObjects, st.latestObjects)
  st.latestObjects = objectsToSync

  const activeIds = new Set(objectsToSync.map((o) => o.id))
  const selSet = new Set(selectedIds)
  const ghostIds = computeViewportGhostIds(
    objectsToSync,
    currentFolderId,
    editingVectorId
  )
  const { ghostIds: soloGhostIds, hiddenIds: soloHiddenIds } =
    resolveSoloVisibility(objectsToSync, soloIds ?? null, soloMode ?? "off")
  if (soloGhostIds) {
    for (const id of soloGhostIds) ghostIds.add(id)
  }
  const focusDimmedIds = computeToolFocusDimmedIds(
    objectsToSync,
    selectedIds,
    toolMode,
    ghostIds
  )
  const visualDimmedIds =
    focusDimmedIds.size > 0
      ? new Set([...ghostIds, ...focusDimmedIds])
      : ghostIds

  for (const [id, mesh] of st.meshMap.entries()) {
    if (!activeIds.has(id)) {
      applyLiveClipPreview(mesh, null)
      mesh.parent?.remove(mesh)
      const section = mesh.getObjectByName("clip_solid_section")
      section?.traverse((child: THREE.Object3D) => {
        if (child instanceof THREE.Mesh) {
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material]
          for (const material of materials) material?.dispose()
          if (child.userData.ownsGeometry) child.geometry.dispose()
        }
      })
      if (section) mesh.remove(section)
      mesh.traverse((child: THREE.Object3D) => {
        if (
          child.name === "clip_solid_section" ||
          child.parent?.name === "clip_solid_section"
        ) {
          return
        }
        const geomChild = child as THREE.Mesh
        if (geomChild.geometry && geomChild.geometry !== mesh.geometry) {
          geomChild.geometry.dispose()
        }
        if (child !== mesh && geomChild.material) {
          const materials = Array.isArray(geomChild.material)
            ? geomChild.material
            : [geomChild.material]
          for (const mat of materials) mat?.dispose()
        }
      })
      releaseGeometry(
        (mesh.userData?.retainedGeometry as THREE.BufferGeometry | undefined) ??
          mesh.geometry
      )
      mesh.userData.retainedGeometry = null
      if (mesh.material) {
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material]
        for (const material of materials) material?.dispose()
      }
      st.meshMap.delete(id)
    }
  }
  for (const [id, node] of st.objectMap.entries()) {
    if (!activeIds.has(id)) {
      node.parent?.remove(node)
      st.objectMap.delete(id)
    }
  }
  for (const [id, entry] of st.csgPreviewMap.entries()) {
    if (!activeIds.has(id)) {
      entry.mesh.parent?.remove(entry.mesh)
      entry.mesh.geometry.dispose()
      const materials = Array.isArray(entry.mesh.material)
        ? entry.mesh.material
        : [entry.mesh.material]
      for (const material of materials) material?.dispose()
      st.csgPreviewMap.delete(id)
    }
  }

  for (const obj of objectsToSync) {
    if (obj.isAssembly) {
      let groupNode = st.objectMap.get(obj.id)
      if (!(groupNode instanceof THREE.Group)) {
        if (groupNode) groupNode.parent?.remove(groupNode)
        groupNode = new THREE.Group()
        groupNode.userData = { objId: obj.id, isAssembly: true }
        st.objectMap.set(obj.id, groupNode)
      }
      groupNode.visible = obj.visible && !soloHiddenIds?.has(obj.id)
      groupNode.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
      groupNode.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
      groupNode.rotation.set(
        THREE.MathUtils.degToRad(obj.rot.x),
        THREE.MathUtils.degToRad(obj.rot.y),
        THREE.MathUtils.degToRad(obj.rot.z),
        "ZYX"
      )
      continue
    }

    const hasVertexColors = Boolean(obj.geometry.attributes?.color)
    let mesh: THREE.Mesh | undefined = st.meshMap.get(obj.id)
    if (!mesh) {
      mesh = new THREE.Mesh(
        obj.geometry,
        new THREE.MeshStandardMaterial({
          color: hasVertexColors
            ? new THREE.Color("#FFFFFF")
            : new THREE.Color(obj.color),
          vertexColors: hasVertexColors,
          roughness: 0.52,
          metalness: 0.04,
          side: THREE.DoubleSide,
          flatShading: true,
        })
      )
      retainGeometry(obj.geometry)
      mesh.userData = {
        objId: obj.id,
        lastTransformSig: "",
        retainedGeometry: obj.geometry,
      }
      st.meshMap.set(obj.id, mesh)
      st.objectMap.set(obj.id, mesh)
    } else if (mesh.geometry !== obj.geometry) {
      releaseGeometry(
        (mesh.userData?.retainedGeometry as THREE.BufferGeometry | undefined) ??
          mesh.geometry
      )
      retainGeometry(obj.geometry)
      mesh.geometry = obj.geometry
      mesh.userData.retainedGeometry = obj.geometry
      mesh.userData.lastTransformSig = ""
      for (const childName of [
        "sel_brackets",
        "bed_contact",
        "wireframe_overlay",
        "cavity_edges_overlay",
      ]) {
        const oldChild = mesh.getObjectByName(childName)
        if (oldChild) {
          mesh.remove(oldChild)
          const oldGeometry = (oldChild as THREE.Mesh).geometry
          if (oldGeometry) oldGeometry.dispose()
          for (const [key, geometry] of bracketGeometryCache.current.entries()) {
            if (geometry === oldGeometry) bracketGeometryCache.current.delete(key)
          }
          if ((oldChild as THREE.Mesh).material) {
            const materials = Array.isArray((oldChild as THREE.Mesh).material)
              ? ((oldChild as THREE.Mesh).material as THREE.Material[])
              : [(oldChild as THREE.Mesh).material as THREE.Material]
            for (const material of materials) material.dispose()
          }
        }
      }
    }

    mesh.visible = mesh.userData.__hiddenByOrganicCut
      ? false
      : obj.visible && !soloHiddenIds?.has(obj.id)
    mesh.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
    mesh.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
    mesh.rotation.set(
      THREE.MathUtils.degToRad(obj.rot.x),
      THREE.MathUtils.degToRad(obj.rot.y),
      THREE.MathUtils.degToRad(obj.rot.z),
      "ZYX"
    )

    const mat = mesh.material as THREE.MeshStandardMaterial
    if (mat.vertexColors !== hasVertexColors) {
      mat.vertexColors = hasVertexColors
      mat.needsUpdate = true
    }

    const isGhosted = Boolean(obj.isGhostContext) || ghostIds.has(obj.id)
    const isFocusDimmed = focusDimmedIds.has(obj.id)
    const isDimmed = isGhosted || isFocusDimmed
    const isSel = !isDimmed && selSet.has(obj.id)

    if (isDimmed) {
      mat.color.set("#64748B")
      mat.vertexColors = false
      mat.transparent = true
      mat.opacity = 0.22
      mat.depthWrite = false
      mesh.renderOrder = 1
    } else if (obj.isHole) {
      mat.color.set("#F87171")
      mat.transparent = true
      mat.opacity = 0.44
      mat.depthWrite = false
      mesh.renderOrder = 2
    } else if (mat instanceof THREE.MeshStandardMaterial) {
      applySceneObjectMeshAppearance(
        mat,
        mesh.geometry,
        obj,
        objectsToSync,
        selectedIds
      )
      mesh.renderOrder =
        resolveSceneObjectOpacity(objectsToSync, obj) < 0.99 ? 2 : 0
    }

    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.emissive.set(
        obj.isHole ? (isSel ? "#EF4444" : "#7F1D1D") : "#000000"
      )
      mat.emissiveIntensity = obj.isHole ? (isSel ? 0.16 : 0.12) : 0
    }

    let cavityOverlay = mesh.getObjectByName("cavity_edges_overlay") as
      | THREE.LineSegments
      | undefined
    const showCavity =
      obj.visible && !isDimmed && !obj.isHole && !isTextSceneObject(obj)
    if (showCavity) {
      if (!cavityOverlay) {
        const edgesGeo = buildCavityEdgesGeometry(
          mesh.geometry,
          20,
          isTextSceneObject(obj)
        )
        const edgesMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
        })
        cavityOverlay = new THREE.LineSegments(edgesGeo, edgesMat)
        cavityOverlay.name = "cavity_edges_overlay"
        cavityOverlay.renderOrder = 1
        cavityOverlay.onBeforeRender = () => {
          const parentMat = mesh.material as THREE.MeshStandardMaterial
          edgesMat.clippingPlanes = parentMat.clippingPlanes ?? null
          edgesMat.opacity = parentMat.transparent
            ? Math.min(0.15, parentMat.opacity * 0.25)
            : 0.15
        }
        mesh.add(cavityOverlay)
      }
      cavityOverlay.visible = true
    } else if (cavityOverlay) {
      cavityOverlay.visible = false
    }

    let wireOverlay = mesh.getObjectByName("wireframe_overlay") as
      | THREE.LineSegments
      | undefined
    const topologyMode = showWireframe ? "tri" : showQuads ? "quad" : null
    if (topologyMode && obj.visible && !isGhosted) {
      if (!wireOverlay) {
        wireOverlay = new THREE.LineSegments(
          topologyMode === "tri"
            ? new THREE.WireframeGeometry(obj.geometry)
            : buildQuadWireframeGeometry(obj.geometry),
          new THREE.LineBasicMaterial({
            color: isSel ? 0x14b8a6 : 0x475569,
            transparent: true,
            opacity: isSel ? 0.85 : 0.55,
          })
        )
        wireOverlay.name = "wireframe_overlay"
        wireOverlay.renderOrder = 1
        wireOverlay.userData.topologyMode = topologyMode
        wireOverlay.userData.geometryVersion = obj.geometry.uuid
        mesh.add(wireOverlay)
      } else {
        if (
          wireOverlay.userData.topologyMode !== topologyMode ||
          wireOverlay.userData.geometryVersion !== obj.geometry.uuid
        ) {
          wireOverlay.geometry.dispose()
          wireOverlay.geometry =
            topologyMode === "tri"
              ? new THREE.WireframeGeometry(obj.geometry)
              : buildQuadWireframeGeometry(obj.geometry)
          wireOverlay.userData.topologyMode = topologyMode
          wireOverlay.userData.geometryVersion = obj.geometry.uuid
        }
        const wireMat = wireOverlay.material as THREE.LineBasicMaterial
        wireMat.color.setHex(isSel ? 0x14b8a6 : 0x475569)
        wireMat.opacity = isSel ? 0.85 : 0.55
      }
      wireOverlay.visible = true
    } else if (wireOverlay) {
      wireOverlay.visible = false
    }

    const transformSig = `${obj.pos.x}_${obj.pos.y}_${obj.pos.z}_${obj.rot.x}_${obj.rot.y}_${obj.rot.z}_${obj.scale.sx}_${obj.scale.sy}_${obj.scale.sz}`
    if (mesh.userData.lastTransformSig !== transformSig) {
      mesh.userData.lastTransformSig = transformSig
      mesh.updateMatrixWorld(true)
      const minWorldZ = computeMinWorldZForGeometry(
        mesh.geometry,
        mesh.matrixWorld
      )
      mesh.userData.minWorldZ = minWorldZ
      mesh.userData.isTouchingBed =
        !obj.isHole && !isGhosted && Math.abs(minWorldZ) <= 0.18
    }
    mesh.castShadow = !obj.isHole && !isDimmed && !mesh.userData.isTouchingBed

    const isTouchingBed = Boolean(mesh.visible && mesh.userData.isTouchingBed)
    let bedContact = mesh.getObjectByName("bed_contact") as THREE.Mesh | undefined
    if (isTouchingBed) {
      const e = mesh.matrixWorld.elements
      const contactSig = `${e[0].toFixed(4)}_${e[1].toFixed(4)}_${e[2].toFixed(4)}_${e[4].toFixed(4)}_${e[5].toFixed(4)}_${e[6].toFixed(4)}_${e[8].toFixed(4)}_${e[9].toFixed(4)}_${e[10].toFixed(4)}`
      if (!bedContact) {
        bedContact = new THREE.Mesh(
          buildBottomContactGeometry(
            obj.geometry,
            mesh.matrixWorld,
            mesh.userData.minWorldZ
          ),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(accentBorder),
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          })
        )
        bedContact.name = "bed_contact"
        bedContact.userData.contactSig = contactSig
        mesh.add(bedContact)
      } else if (bedContact.userData.contactSig !== contactSig) {
        const oldGeom = bedContact.geometry
        bedContact.geometry = buildBottomContactGeometry(
          obj.geometry,
          mesh.matrixWorld,
          mesh.userData.minWorldZ
        )
        bedContact.userData.contactSig = contactSig
        oldGeom.dispose()
      }
      bedContact.visible = true
    } else if (bedContact) {
      bedContact.visible = false
    }
  }

  for (const obj of objectsToSync) {
    const node: THREE.Object3D | undefined = st.objectMap.get(obj.id)
    if (!node) continue
    const expectedParent: THREE.Object3D =
      (obj.parentId && st.objectMap.get(obj.parentId)) || st.scene
    if (node.parent !== expectedParent) {
      expectedParent.add(node)
    }
  }

  st.scene.updateMatrixWorld(true)

  for (const obj of objectsToSync) {
    if (!obj.isAssembly) continue
    const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
    if (!groupNode) continue
    const isAncestorOfCurrent =
      currentFolderId !== null &&
      (obj.id === currentFolderId ||
        isDescendantOfFolder(objectsToSync, currentFolderId, obj.id))
    const hasVisibleChild = objectsToSync.some(
      (child) =>
        child.parentId === obj.id &&
        !child.isGhostContext &&
        child.visible &&
        !soloHiddenIds?.has(child.id)
    )

    if (
      !soloHiddenIds?.has(obj.id) &&
      obj.visible &&
      !isAncestorOfCurrent &&
      hasVisibleChild
    ) {
      refreshAssemblyAppearanceInScene(obj.id, objectsToSync, {
        meshMap: st.meshMap,
        objectMap: st.objectMap,
        csgPreviewMap: st.csgPreviewMap,
        assemblyCsgCacheRef,
        selectedIds,
        ghostIds: visualDimmedIds,
        hiddenIds: soloHiddenIds ?? undefined,
        onRequestAssemblyCsg: (groupId, options) =>
          onRequestAssemblyCsg(groupId, options),
      })
    } else {
      const entry = st.csgPreviewMap.get(obj.id)
      if (entry) entry.mesh.visible = false
    }
  }

  reconcileNestedAssemblyPreviews(objectsToSync, st.meshMap, st.csgPreviewMap)
  st.scene.updateMatrixWorld(true)

  for (const obj of objectsToSync) {
    if (!obj.isAssembly) continue
    const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
    if (!groupNode) continue
    const csgPreviewMesh = st.csgPreviewMap.get(obj.id)?.mesh
    if (csgPreviewMesh) {
      let cavityOverlay = csgPreviewMesh.getObjectByName(
        "cavity_edges_overlay"
      ) as THREE.LineSegments | undefined
      if (
        cavityOverlay &&
        cavityOverlay.userData?.sourceGeometry !== csgPreviewMesh.geometry
      ) {
        csgPreviewMesh.remove(cavityOverlay)
        cavityOverlay.geometry.dispose()
        ;(cavityOverlay.material as THREE.Material).dispose()
        cavityOverlay = undefined
      }
      const showCavity =
        csgPreviewMesh.visible &&
        obj.visible &&
        !obj.isGhostContext &&
        !visualDimmedIds.has(obj.id)
      if (showCavity) {
        if (!cavityOverlay) {
          const edgesGeo = buildCavityEdgesGeometry(csgPreviewMesh.geometry, 20)
          const edgesMat = new THREE.LineBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.15,
            depthWrite: false,
          })
          cavityOverlay = new THREE.LineSegments(edgesGeo, edgesMat)
          cavityOverlay.name = "cavity_edges_overlay"
          cavityOverlay.userData.sourceGeometry = csgPreviewMesh.geometry
          cavityOverlay.renderOrder = 1
          cavityOverlay.onBeforeRender = () => {
            const parentMat = (
              Array.isArray(csgPreviewMesh.material)
                ? csgPreviewMesh.material[0]
                : csgPreviewMesh.material
            ) as THREE.MeshStandardMaterial
            edgesMat.clippingPlanes = parentMat?.clippingPlanes ?? null
            edgesMat.opacity = parentMat?.transparent
              ? Math.min(0.15, parentMat.opacity * 0.25)
              : 0.15
          }
          csgPreviewMesh.add(cavityOverlay)
        }
        cavityOverlay.visible = true
      } else if (cavityOverlay) {
        cavityOverlay.visible = false
      }
    }
  }

  syncSelectionBracketsInScene({
    objects: objectsToSync,
    selectedIds,
    toolMode,
    meshMap: st.meshMap,
    objectMap: st.objectMap,
    csgPreviewMap: st.csgPreviewMap,
    bracketGeometryCache: bracketGeometryCache.current,
    ghostIds,
  })

  const activeSelected = objectsToSync.filter(
    (o) =>
      selSet.has(o.id) &&
      o.visible &&
      !o.isGhostContext &&
      !ghostIds.has(o.id) &&
      !soloHiddenIds?.has(o.id)
  )
  if (activeSelected.length > 0) {
    const combinedBox = new THREE.Box3()
    const selectedMeshes: THREE.Object3D[] = []
    const primaryId = selectedIds[selectedIds.length - 1]
    let primaryMesh: THREE.Object3D | null = null
    let hasValid = false
    for (const item of activeSelected) {
      const m = st.objectMap.get(item.id) || st.meshMap.get(item.id)
      if (m) {
        m.updateMatrixWorld(true)
        combinedBox.expandByObject(m)
        if (item.id === primaryId) primaryMesh = m
        else selectedMeshes.push(m)
        hasValid = true
      }
    }
    if (primaryMesh) selectedMeshes.push(primaryMesh)
    st.transformRig.setDashed(
      activeSelected.length === 1 && Boolean(activeSelected[0].isAssembly)
    )
    st.transformRig.setTargets(selectedMeshes)
    if (hasValid && !combinedBox.isEmpty()) {
      const showTransform = st.toolMode === "transform"
      const isCutInvalidTarget =
        st.toolMode === "cut" &&
        (cutToolMode === "section" ||
          cutToolMode === "curve" ||
          cutToolMode === "line" ||
          activeSelected.length !== 1 ||
          Boolean(activeSelected[0]?.isAssembly))
      if (st.toolMode === "cut" && st.cutPlaneState && !isCutInvalidTarget) {
        st.gizmoCtrl.root.position.set(
          st.cutPlaneState.pos.x * 10,
          st.cutPlaneState.pos.y * 10,
          st.cutPlaneState.pos.z * 10
        )
        st.gizmoCtrl.root.quaternion.copy(cutPlaneQuaternion(st.cutPlaneState.rot))
      } else if (st.toolMode !== "cut") {
        const frame = st.transformRig.getFrame()
        st.gizmoCtrl.root.position.copy(frame.center)
        st.gizmoCtrl.root.quaternion.copy(frame.quaternion)
      }
      st.gizmoCtrl.root.visible =
        !showTransform &&
        !isCutInvalidTarget &&
        st.toolMode !== "bevel" &&
        !mirrorPreviewRef.current &&
        !planeConnectorEditActiveRef.current
      st.transformRig.setVisible(showTransform)
    } else {
      st.gizmoCtrl.root.visible = false
      st.transformRig.setVisible(false)
    }
  } else {
    st.gizmoCtrl.root.visible = false
    st.transformRig.setTargets([])
    st.transformRig.setVisible(false)
  }
  syncBevelOverlayMatrix()
  syncArrayPreview()
  requestViewportRender()
}
