import * as THREE from "three"
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"

export interface TouchPointSnapshot {
  pointerId: number
  clientX: number
  clientY: number
}

/**
 * Coordinates 1-finger cut interactions with 2-finger pan/zoom on touch devices.
 *
 * When a cut tool intercepts the first finger (stopPropagation + controls.enabled = false),
 * OrbitControls never sees that pointer. Rather than dispatching a synthetic pointerdown
 * (whose setPointerCapture call fails on mobile browsers), this helper drives two-finger
 * pan and pinch-zoom directly on the camera and OrbitControls whenever the first finger
 * was blocked. When the first finger was NOT blocked (e.g. empty space in Curve point mode),
 * OrbitControls handles the native two-finger DOLLY_PAN gesture untouched.
 *
 * Two-finger mode stays latched until every active touch pointer is lifted so the
 * trailing finger never triggers an accidental tap/cut.
 */
export function createTouchTwoFingerHandoff(
  dom: HTMLElement,
  getCameraAndControls: () => {
    camera: THREE.Camera | undefined
    controls: OrbitControls | undefined
  }
) {
  const pointers = new Map<number, TouchPointSnapshot>()
  let twoFingerActive = false
  let firstPointerBlocked = false
  let manualTwoFinger = false
  let prevMidX = 0
  let prevMidY = 0
  let prevDist = 0

  const panX = new THREE.Vector3()
  const panY = new THREE.Vector3()
  const panOffset = new THREE.Vector3()
  const dollyOffset = new THREE.Vector3()

  const snapshot = (e: PointerEvent): TouchPointSnapshot => ({
    pointerId: e.pointerId,
    clientX: e.clientX,
    clientY: e.clientY,
  })

  const getPairMetrics = () => {
    const it = pointers.values()
    const a = it.next().value as TouchPointSnapshot | undefined
    const b = it.next().value as TouchPointSnapshot | undefined
    if (!a || !b) return null
    const midX = (a.clientX + b.clientX) * 0.5
    const midY = (a.clientY + b.clientY) * 0.5
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
    return { midX, midY, dist }
  }

  const seedGesture = () => {
    const m = getPairMetrics()
    if (!m) return false
    prevMidX = m.midX
    prevMidY = m.midY
    prevDist = m.dist
    return true
  }

  const applyTwoFingerTransform = () => {
    const m = getPairMetrics()
    if (!m) return
    const dx = m.midX - prevMidX
    const dy = m.midY - prevMidY
    const ratio = prevDist > 1e-3 && m.dist > 1e-3 ? prevDist / m.dist : 1
    prevMidX = m.midX
    prevMidY = m.midY
    prevDist = m.dist

    const { camera, controls } = getCameraAndControls()
    if (!camera || !controls) return

    let changed = false
    const width = dom.clientWidth || 1
    const height = dom.clientHeight || 1

    if (controls.enablePan && (dx !== 0 || dy !== 0)) {
      panOffset.set(0, 0, 0)
      if (camera instanceof THREE.PerspectiveCamera) {
        const distToTarget = dollyOffset.copy(camera.position).sub(controls.target).length()
        const halfHeight = distToTarget * Math.tan(((camera.fov / 2) * Math.PI) / 180)
        const scale = (2 * halfHeight) / height
        panX.setFromMatrixColumn(camera.matrix, 0)
        panY.setFromMatrixColumn(camera.matrix, 1)
        panOffset.addScaledVector(panX, -dx * scale)
        panOffset.addScaledVector(panY, dy * scale)
        camera.position.add(panOffset)
        controls.target.add(panOffset)
        changed = true
      } else if (camera instanceof THREE.OrthographicCamera) {
        const scaleX = (camera.right - camera.left) / camera.zoom / width
        const scaleY = (camera.top - camera.bottom) / camera.zoom / height
        panX.setFromMatrixColumn(camera.matrix, 0)
        panY.setFromMatrixColumn(camera.matrix, 1)
        panOffset.addScaledVector(panX, -dx * scaleX)
        panOffset.addScaledVector(panY, dy * scaleY)
        camera.position.add(panOffset)
        controls.target.add(panOffset)
        changed = true
      }
    }

    if (controls.enableZoom && Math.abs(ratio - 1) > 1e-4) {
      if (camera instanceof THREE.PerspectiveCamera) {
        dollyOffset.copy(camera.position).sub(controls.target)
        const curLen = dollyOffset.length()
        if (curLen > 1e-6) {
          const minD = controls.minDistance > 0 ? controls.minDistance : 0.1
          const maxD = Number.isFinite(controls.maxDistance) ? controls.maxDistance : Infinity
          const nextLen = Math.min(maxD, Math.max(minD, curLen * ratio))
          dollyOffset.setLength(nextLen)
          camera.position.copy(controls.target).add(dollyOffset)
          changed = true
        }
      } else if (camera instanceof THREE.OrthographicCamera) {
        const minZ = controls.minZoom > 0 ? controls.minZoom : 1e-4
        const maxZ = Number.isFinite(controls.maxZoom) ? controls.maxZoom : Infinity
        camera.zoom = Math.min(maxZ, Math.max(minZ, camera.zoom / ratio))
        camera.updateProjectionMatrix()
        changed = true
      }
    }

    if (changed) {
      controls.update()
    }
  }

  return {
    /** True from the moment a 2nd finger lands until all fingers are lifted. */
    isTwoFingerActive: () => twoFingerActive,

    /** True when this helper is driving 2-finger pan/zoom directly (first finger was blocked). */
    isManualTwoFinger: () => manualTwoFinger,

    /**
     * Records a touch pointerdown. Returns true if this event just entered
     * two-finger mode and the caller should cancel its active cut gesture and
     * call `startTwoFinger()`.
     */
    onPointerDown(e: PointerEvent): boolean {
      if (e.pointerType !== "touch") return false
      pointers.set(e.pointerId, snapshot(e))
      if (pointers.size >= 2) {
        if (!twoFingerActive) {
          twoFingerActive = true
          return true
        }
        if (manualTwoFinger) {
          // Re-seed when a second finger lands again so the midpoint doesn't jump.
          seedGesture()
        }
      }
      return false
    },

    /** Marks that the current single touch pointerdown was stopped from OrbitControls. */
    markFirstPointerBlocked() {
      if (!twoFingerActive) firstPointerBlocked = true
    },

    /**
     * Call after cancelling the cut gesture on entering two-finger mode.
     * Returns true if this helper took over 2-finger pan/zoom directly
     * (caller should call `e.stopPropagation()` so OrbitControls never sees a lone 2nd finger).
     */
    startTwoFinger(): boolean {
      if (!firstPointerBlocked) return false
      firstPointerBlocked = false
      manualTwoFinger = seedGesture()
      return manualTwoFinger
    },

    /** Updates latest coordinates and applies 2-finger pan/zoom when active. */
    onPointerMove(e: PointerEvent) {
      if (e.pointerType !== "touch") return
      if (!pointers.has(e.pointerId)) return
      pointers.set(e.pointerId, snapshot(e))
      if (manualTwoFinger && pointers.size >= 2) {
        applyTwoFingerTransform()
      }
    },

    /** Records a touch pointerup/pointercancel. Returns true if two-finger mode is still consuming gestures. */
    onPointerEnd(e: PointerEvent): boolean {
      if (e.pointerType !== "touch") return false
      pointers.delete(e.pointerId)
      const wasTwoFinger = twoFingerActive
      if (pointers.size === 0) {
        twoFingerActive = false
        firstPointerBlocked = false
        manualTwoFinger = false
      } else if (manualTwoFinger && pointers.size >= 2) {
        seedGesture()
      }
      return wasTwoFinger
    },

    reset() {
      pointers.clear()
      twoFingerActive = false
      firstPointerBlocked = false
      manualTwoFinger = false
      prevMidX = 0
      prevMidY = 0
      prevDist = 0
    },
  }
}
