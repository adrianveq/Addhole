import Module from "manifold-3d"
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url"
import type { ManifoldApi } from "./manifoldTypes"

let manifoldApi: ManifoldApi | null = null
let manifoldLoadError: unknown = null
let manifoldPromise: Promise<ManifoldApi | null> | null = null
let warmupScheduled = false

export function getManifoldApi(): ManifoldApi | null {
  return manifoldApi
}

export function getManifoldLoadError(): unknown {
  return manifoldLoadError
}

export function ensureManifoldReady(): Promise<ManifoldApi | null> {
  if (manifoldApi) return Promise.resolve(manifoldApi)
  if (manifoldPromise) return manifoldPromise
  manifoldPromise = Module({
    locateFile: () => manifoldWasmUrl,
  })
    .then((api) => {
      api.setup()
      manifoldApi = api
      manifoldLoadError = null
      return api
    })
    .catch((err: unknown) => {
      manifoldLoadError = err
      manifoldPromise = null
      if (typeof window !== "undefined") {
        console.warn("AddHole: failed to initialize manifold-3d WASM:", err)
      }
      return null
    })
  return manifoldPromise
}

export function scheduleManifoldWarmup(): void {
  if (warmupScheduled || manifoldApi || typeof window === "undefined") return
  warmupScheduled = true
  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    }
  ).requestIdleCallback
  if (typeof ric === "function") {
    ric(
      () => {
        void ensureManifoldReady()
      },
      { timeout: 1500 }
    )
  } else {
    window.setTimeout(() => {
      void ensureManifoldReady()
    }, 1200)
  }
}
