import * as React from "react"
import {
  DEFAULT_UI_THEME,
  UiTheme,
  clearStoredUiTheme,
  createThemeHelpers,
  hexToRgba,
  lightenHex,
  readStoredUiTheme,
  writeStoredUiTheme,
} from "../styles/uiStyles"
import { safeRemoveItem } from "../utils/safeStorage"
import type { SceneControllerHandle } from "../types/editor"

export interface UseUiThemeOptions {
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  radius: number
  onResetLayout: () => void
}

export function useUiTheme({
  sceneRef,
  radius,
  onResetLayout,
}: UseUiThemeOptions) {
  const baseTheme = React.useMemo<UiTheme>(
    () => ({
      accent: DEFAULT_UI_THEME.accent,
      background: DEFAULT_UI_THEME.background,
      surface: DEFAULT_UI_THEME.surface,
    }),
    []
  )
  const [uiTheme, setUiTheme] = React.useState<UiTheme>(() => ({
    ...baseTheme,
    ...readStoredUiTheme(),
  }))
  const uiThemeRef = React.useRef(uiTheme)
  const themeCommitTimeoutRef = React.useRef<number | null>(null)
  const accent = uiTheme.accent
  const accentBorder = lightenHex(accent, 0.28)
  const bgHex = uiTheme.background
  const surfaceHex = uiTheme.surface

  React.useEffect(() => {
    const root = document.documentElement.style
    root.setProperty("--addhole-accent", accent)
    root.setProperty("--addhole-accent-border", accentBorder)
    root.setProperty("--addhole-accent-soft", hexToRgba(accent, 0.22))
    root.setProperty("--addhole-bg", bgHex)
    root.setProperty("--addhole-bg-pill", hexToRgba(bgHex, 0.94))
    root.setProperty("--addhole-bg-pill-soft", hexToRgba(bgHex, 0.85))
    root.setProperty("--addhole-bg-overlay", hexToRgba(bgHex, 0.92))
    root.setProperty("--addhole-bg-track", hexToRgba(bgHex, 0.35))
    root.setProperty("--addhole-surface", surfaceHex)
  }, [accent, accentBorder, bgHex, surfaceHex])

  React.useEffect(
    () => () => {
      if (themeCommitTimeoutRef.current !== null) {
        window.clearTimeout(themeCommitTimeoutRef.current)
      }
    },
    []
  )

  const patchUiTheme = React.useCallback(
    (patch: Partial<UiTheme>) => {
      const next = { ...uiThemeRef.current, ...patch }
      uiThemeRef.current = next
      const nextAccentBorder = lightenHex(next.accent, 0.28)
      sceneRef.current?.updateThemeColors?.({
        background: next.background,
        accentBorder: nextAccentBorder,
      })

      if (themeCommitTimeoutRef.current !== null) {
        window.clearTimeout(themeCommitTimeoutRef.current)
      }
      themeCommitTimeoutRef.current = window.setTimeout(() => {
        themeCommitTimeoutRef.current = null
        writeStoredUiTheme(next)
        setUiTheme(next)
      }, 50)
    },
    [sceneRef]
  )

  const resetUiTheme = React.useCallback(() => {
    if (themeCommitTimeoutRef.current !== null) {
      window.clearTimeout(themeCommitTimeoutRef.current)
      themeCommitTimeoutRef.current = null
    }
    uiThemeRef.current = baseTheme
    clearStoredUiTheme()
    setUiTheme(baseTheme)
    sceneRef.current?.updateThemeColors?.({
      background: baseTheme.background,
      accentBorder: lightenHex(baseTheme.accent, 0.28),
    })
    onResetLayout()
    safeRemoveItem("addhole-objects-panel-height")
    safeRemoveItem("adivi-objects-panel-height")
    safeRemoveItem("addhole.objectsPanelWidth")
    safeRemoveItem("adivi.objectsPanelWidth")
    safeRemoveItem("addhole.inspectorPanelWidth")
    safeRemoveItem("adivi.inspectorPanelWidth")
  }, [baseTheme, onResetLayout, sceneRef])

  const helpers = React.useMemo(
    () => createThemeHelpers(accent, accentBorder, radius, surfaceHex),
    [accent, accentBorder, radius, surfaceHex]
  )

  return {
    uiTheme,
    accent,
    accentBorder,
    bgHex,
    surfaceHex,
    patchUiTheme,
    resetUiTheme,
    ...helpers,
  }
}
