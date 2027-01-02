import * as React from "react"
import { createPortal } from "react-dom"
import { APP_VERSION } from "../constants/editorConfig"
import {
  EditingGroupState,
  LengthUnit,
  SceneControllerHandle,
  SceneObject,
} from "../types/editor"
import { UI_COLORS, UiTheme, Z } from "../styles/uiStyles"
import { Icon } from "./Icon"
import { ObjectsTreePanel } from "./toolbar/ObjectsTreePanel"
import { useLanguage } from "../i18n/LanguageContext"
import { SUPPORTED_LANGUAGES } from "../i18n/translations"

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

export const TopToolbar = React.memo(function TopToolbar({
  topOffset,
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  sqToolBtn,
  setAboutModalOpen,
  onOpenShortcuts,
  onOpenChangelog,
  onNewProject,
  onSaveProject,
  onExport,
  onSnapshot,
  onSnapshotSettings,
  canSaveProject,
  uiTheme,
  onChangeUiTheme,
  onResetUiTheme,
  onTriggerFileInput,
  addMenuOpen,
  setAddMenuOpen,
  marqueeSelectMode,
  setMarqueeSelectMode,
  allObjects,
  gridSizeCm,
  gridDepthCm,
  currentFolderId,
  setCurrentFolderId,
  navigateFolderBack,
  breadcrumbs,
  canGroupSelected,
  editingGroupState,
  exitGroupIsolation,
  histFlags,
  handleUndo,
  handleRedo,
  copySelected,
  cutSelected,
  pasteSelected,
  duplicateSelected,
  hasClipboard,
  visibleListObjects,
  onOpenContextMenu,
  objectsCollapsed,
  inspectorCollapsed,
  setObjectsCollapsed,
  selectedIds,
  setSelectedIds,
  handleGroupSelected,
  canUngroupSelected,
  handleUngroupSelected,
  canSplitSelected,
  splitCount,
  handleSplitSelected,
  canUnifySelected,
  handleUnifySelected,
  selectedObj,
  objectsListHeight,
  setObjectsListHeight,
  objectsPanelWidth,
  setObjectsPanelWidth,
  collapsedGroups,
  setCollapsedGroups,
  enterGroupIsolation,
  enterVectorEditor,
  enterTextEditor,
  editingTextId,
  colorPopoverId,
  setColorPopoverId,
  renamingId,
  setRenamingId,
  renameText,
  setRenameText,
  patchObject,
  onLinkInstances,
  onRequestUnlinkInstance,
  beginHistorySession,
  sceneRef,
  moveObjectInList,
  moveObjectInHierarchy,
  requestDeleteObjects,
  lengthUnit = "mm",
  measurements = [],
  measureProportional = true,
  onToggleMeasureProportional,
  onScaleMeasurement,
  onToggleMeasurementVisible,
  onDeleteMeasurement,
  onClearMeasurements,
  onFlashMeasurement,
}: {
  topOffset: number
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  sqToolBtn: (active?: boolean) => React.CSSProperties
  setAboutModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  onOpenShortcuts: () => void
  onOpenChangelog: () => void
  onNewProject: () => void
  onSaveProject: () => void
  onExport: () => void
  onSnapshot: () => void
  onSnapshotSettings: () => void
  canSaveProject: boolean
  uiTheme: UiTheme
  onChangeUiTheme: (patch: Partial<UiTheme>) => void
  onResetUiTheme: () => void
  onTriggerFileInput: () => void
  addMenuOpen: boolean
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  marqueeSelectMode: boolean
  setMarqueeSelectMode: React.Dispatch<React.SetStateAction<boolean>>
  allObjects: SceneObject[]
  gridSizeCm?: number
  gridDepthCm?: number
  currentFolderId: string | null
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  breadcrumbs: { id: string | null; name: string }[]
  canGroupSelected: boolean
  editingGroupState: EditingGroupState | null
  exitGroupIsolation: (nextSelectedIdsAfterExit?: string[]) => Promise<void>
  histFlags: { canUndo: boolean; canRedo: boolean }
  handleUndo: () => void
  handleRedo: () => void
  copySelected: () => void
  cutSelected: () => void
  pasteSelected: () => void
  duplicateSelected: () => void
  hasClipboard: boolean
  visibleListObjects: SceneObject[]
  onOpenContextMenu?: (x: number, y: number) => void
  objectsCollapsed: boolean
  inspectorCollapsed: boolean
  setObjectsCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  selectedIds: string[]
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  handleGroupSelected: () => void
  canUngroupSelected: boolean
  handleUngroupSelected: () => void
  canSplitSelected: boolean
  splitCount: number
  handleSplitSelected: () => void
  canUnifySelected: boolean
  handleUnifySelected: () => void
  selectedObj: SceneObject | null
  objectsListHeight: number
  setObjectsListHeight: React.Dispatch<React.SetStateAction<number>>
  objectsPanelWidth: number
  setObjectsPanelWidth: React.Dispatch<React.SetStateAction<number>>
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  enterGroupIsolation: (groupId: string, initialChildIndex?: number) => void
  enterVectorEditor: (objectId: string) => void
  enterTextEditor: (objectId: string) => void
  editingTextId?: string | null
  colorPopoverId: string | null
  setColorPopoverId: React.Dispatch<React.SetStateAction<string | null>>
  renamingId: string | null
  setRenamingId: React.Dispatch<React.SetStateAction<string | null>>
  renameText: string
  setRenameText: React.Dispatch<React.SetStateAction<string>>
  patchObject: (id: string, fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  onLinkInstances?: (ids: string[]) => void
  onRequestUnlinkInstance?: (id: string) => void
  beginHistorySession: () => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  moveObjectInList: (id: string, direction: -1 | 1) => void
  moveObjectInHierarchy: (
    id: string,
    targetId: string,
    placement: "before" | "after" | "inside"
  ) => void
  requestDeleteObjects: (ids: string[]) => void
  lengthUnit?: LengthUnit
  measurements?: import("../types/editor").SavedMeasurement[]
  measureProportional?: boolean
  onToggleMeasureProportional?: () => void
  onScaleMeasurement?: (id: string, factor: number) => void
  onToggleMeasurementVisible?: (id: string) => void
  onDeleteMeasurement?: (id: string) => void
  onClearMeasurements?: () => void
  onFlashMeasurement?: (id: string) => void
}) {
  const { lang, setLang, t } = useLanguage()
  const [installPrompt, setInstallPrompt] = React.useState<BeforeInstallPromptEvent | null>(null)

  React.useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true
    if (isStandalone) return

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    const handleAppInstalled = () => {
      setInstallPrompt(null)
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt)
    window.addEventListener("appinstalled", handleAppInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt)
      window.removeEventListener("appinstalled", handleAppInstalled)
    }
  }, [])

  const handleInstallApp = React.useCallback(async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    const { outcome } = await installPrompt.userChoice
    if (outcome === "accepted") {
      setInstallPrompt(null)
    }
  }, [installPrompt])

  const handleHardRefresh = React.useCallback(async () => {
    try {
      if ("caches" in window) {
        const keys = await window.caches.keys()
        await Promise.all(keys.map((key) => window.caches.delete(key)))
      }
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations()
        await Promise.all(registrations.map((reg) => reg.unregister()))
      }
    } catch {
      // Fall through to full page reload even if cache/SW cleanup is unavailable.
    } finally {
      window.location.reload()
    }
  }, [])
  const [mainMenuOpen, setMainMenuOpen] = React.useState(false)
  const [mainMenuRect, setMainMenuRect] = React.useState<{ top: number; left: number; maxHeight: number } | null>(null)
  const mainMenuRef = React.useRef<HTMLDivElement>(null)
  const mainMenuDropdownRef = React.useRef<HTMLDivElement>(null)

  React.useLayoutEffect(() => {
    if (!mainMenuOpen) {
      setMainMenuRect(null)
      return
    }
    const updateRect = () => {
      const rect = mainMenuRef.current?.getBoundingClientRect()
      if (!rect) return
      const top = rect.bottom + 6
      setMainMenuRect({
        top,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 236)),
        maxHeight: Math.max(120, window.innerHeight - top - 12),
      })
    }
    updateRect()
    window.addEventListener("resize", updateRect)
    return () => window.removeEventListener("resize", updateRect)
  }, [mainMenuOpen])

  React.useEffect(() => {
    if (!mainMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (
        !mainMenuRef.current?.contains(target) &&
        !mainMenuDropdownRef.current?.contains(target)
      ) {
        setMainMenuOpen(false)
      }
    }
    window.addEventListener("pointerdown", onPointerDown)
    return () => window.removeEventListener("pointerdown", onPointerDown)
  }, [mainMenuOpen])

  const closeMenu = () => setMainMenuOpen(false)

  const menuItem = (
    label: string,
    icon: string,
    onClick: () => void,
    disabled = false,
    itemStyle?: React.CSSProperties
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (disabled) return
        closeMenu()
        onClick()
      }}
      style={{
        width: "100%",
        padding: "7px 10px",
        borderRadius: Math.min(5, rSm),
        border: "none",
        background: "transparent",
        color: UI_COLORS.text,
        fontSize: 12.5,
        fontWeight: 600,
        display: "flex",
        alignItems: "center",
        gap: 8,
        cursor: disabled ? "not-allowed" : "pointer",
        textAlign: "left",
        opacity: disabled ? 0.4 : 1,
        ...itemStyle,
      }}
      className="addhole-ctx-btn"
    >
      <Icon name={icon} size={14} />
      <span>{label}</span>
    </button>
  )

  return (
    <div
      className={`addhole-top-toolbar${objectsCollapsed ? "" : " addhole-top-toolbar-expanded"}${inspectorCollapsed ? "" : " addhole-mobile-inspector-open"}`}
      style={{
        position: "absolute",
        top: topOffset,
        left: 14,
        width: 520,
        maxWidth: "calc(100vw - 28px)",
        display: "flex",
        flexDirection: "column",
        gap: 7,
        zIndex: Z.panel,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          flexWrap: "nowrap",
          width: "max-content",
          maxWidth: "100%",
          overflow: "visible",
          pointerEvents: "auto",
        }}
      >
        <div
          ref={mainMenuRef}
          onPointerDown={(event) => event.stopPropagation()}
          style={{ position: "relative", flexShrink: 0 }}
        >
          <button
            type="button"
            title={t("menu.label")}
            onClick={() => setMainMenuOpen((open) => !open)}
            style={sqToolBtn(mainMenuOpen)}
          >
            <img
              src="/addhole-logo-64.png"
              alt=""
              width={26}
              height={26}
              style={{
                display: "block",
                borderRadius: 3,
                objectFit: "cover",
                filter: mainMenuOpen
                  ? "brightness(0.18) saturate(0.55)"
                  : "none",
              }}
            />
          </button>
          {mainMenuOpen && mainMenuRect && createPortal(
            <div
              ref={mainMenuDropdownRef}
              className="addhole-main-menu-dropdown addhole-inspector-scroll"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{
                ...glass,
                position: "fixed",
                top: mainMenuRect.top,
                left: mainMenuRect.left,
                width: 228,
                maxHeight: mainMenuRect.maxHeight,
                overflowY: "auto",
                overscrollBehavior: "contain",
                borderRadius: rSm,
                padding: 5,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                zIndex: Z.popover,
                fontFamily: "Inter, system-ui, sans-serif",
                userSelect: "none",
                boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
              }}
            >
              {menuItem(t("menu.newProject"), "filePlus", onNewProject)}
              {menuItem(t("menu.openImport"), "upload", onTriggerFileInput)}
              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                {menuItem(t("menu.snapshot"), "camera", onSnapshot, false, { flex: 1, width: "auto" })}
                <button
                  type="button"
                  title={t("menu.snapshotSettings")}
                  aria-label={t("menu.snapshotSettings")}
                  onClick={() => {
                    closeMenu()
                    onSnapshotSettings()
                  }}
                  style={{
                    width: 28,
                    height: 28,
                    flexShrink: 0,
                    border: "none",
                    borderRadius: Math.min(5, rSm),
                    background: "transparent",
                    color: "#94A3B8",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                  className="addhole-ctx-btn"
                >
                  <Icon name="gear" size={14} />
                </button>
              </div>
              {menuItem(t("menu.save"), "save", onSaveProject, !canSaveProject)}
              {menuItem(t("bottom.exportLabel"), "download", onExport, !canSaveProject)}

              <div
                style={{
                  height: 1,
                  margin: "4px 6px",
                  backgroundColor: "rgba(255,255,255,0.1)",
                }}
              />

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "4px 10px 2px",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#94A3B8",
                    letterSpacing: 0.2,
                  }}
                >
                  <Icon name="palette" size={14} />
                  {t("menu.colors")}
                </span>
                <button
                  type="button"
                  title={t("menu.resetUiTitle")}
                  onClick={onResetUiTheme}
                  style={{
                    background: "none",
                    border: "none",
                    color: accentBorder,
                    fontSize: 11,
                    fontWeight: 700,
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  {t("menu.resetUi")}
                </button>
              </div>
              {(
                [
                  [t("menu.theme.accent"), "accent"],
                  [t("menu.theme.background"), "background"],
                  [t("menu.theme.panels"), "surface"],
                ] as const
              ).map(([label, key]) => (
                <label
                  key={key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "5px 10px",
                    borderRadius: Math.min(5, rSm),
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  className="addhole-ctx-btn"
                >
                  <span>{label}</span>
                  <span
                    style={{
                      position: "relative",
                      width: 18,
                      height: 18,
                      borderRadius: 99,
                      backgroundColor: uiTheme[key],
                      backgroundImage: `linear-gradient(${uiTheme[key]}, ${uiTheme[key]}), conic-gradient(#cbd5e1 90deg, #334155 0 180deg, #cbd5e1 0 270deg, #334155 0)`,
                      backgroundSize: "auto, 8px 8px",
                      border: "1.5px solid rgba(255,255,255,0.75)",
                      overflow: "hidden",
                      flexShrink: 0,
                    }}
                  >
                    <input
                      type="color"
                      aria-label={label}
                      value={uiTheme[key]}
                      onChange={(e) => onChangeUiTheme({ [key]: e.target.value })}
                      style={{
                        position: "absolute",
                        inset: -6,
                        width: 32,
                        height: 32,
                        opacity: 0,
                        cursor: "pointer",
                        border: "none",
                        padding: 0,
                      }}
                    />
                  </span>
                </label>
              ))}

              <div
                style={{
                  height: 1,
                  margin: "4px 6px",
                  backgroundColor: "rgba(255,255,255,0.1)",
                }}
              />
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "4px 10px",
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <span style={{ color: "#CBD5E1" }}>{t("menu.language")}</span>
                <div
                  style={{
                    display: "inline-flex",
                    borderRadius: Math.min(5, rSm),
                    border: "1px solid rgba(255,255,255,0.12)",
                    overflow: "hidden",
                  }}
                >
                  {(SUPPORTED_LANGUAGES).map((code) => {
                    const active = lang === code
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setLang(code)}
                        style={{
                          border: "none",
                          padding: "2px 8px",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                          background: active ? accentBorder : "transparent",
                          color: active ? "#0F172A" : "#94A3B8",
                        }}
                      >
                        {code.toUpperCase()}
                      </button>
                    )
                  })}
                </div>
              </div>
              {menuItem(t("menu.shortcuts"), "keyboard", onOpenShortcuts)}
              {menuItem(t("menu.info"), "info", () => setAboutModalOpen(true))}
              <a
                href="https://www.adivi.pl/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => closeMenu()}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.08)"
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent"
                }}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "7px 10px",
                  borderRadius: rSm,
                  backgroundColor: "transparent",
                  color: UI_COLORS.text,
                  fontSize: 12.5,
                  fontWeight: 600,
                  textDecoration: "none",
                  cursor: "pointer",
                  boxSizing: "border-box",
                  transition: "background-color 0.15s ease",
                }}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
                <span>Adivi Studio</span>
              </a>
              {installPrompt && menuItem(t("menu.installApp"), "download", () => void handleInstallApp())}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "0 10px 4px",
                  fontSize: 10.5,
                  color: UI_COLORS.textMuted,
                  fontWeight: 600,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMainMenuOpen(false)
                    onOpenChangelog()
                  }}
                  title={t("modal.changelog.openHint")}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    margin: 0,
                    cursor: "pointer",
                    fontSize: 10.5,
                    color: UI_COLORS.textMuted,
                    fontWeight: 600,
                  }}
                >
                  Addhole {APP_VERSION}
                </button>
                <button
                  type="button"
                  title={t("menu.refreshApp")}
                  aria-label={t("menu.refreshApp")}
                  onClick={() => void handleHardRefresh()}
                  className="addhole-ctx-btn"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 16,
                    height: 16,
                    padding: 0,
                    border: "none",
                    borderRadius: 4,
                    background: "transparent",
                    color: "#94A3B8",
                    cursor: "pointer",
                  }}
                >
                  <Icon name="refresh" size={10} strokeWidth={2} />
                </button>
              </div>
            </div>,
            document.body
          )}
        </div>

        <button
          type="button"
          data-testid="toolbar-add-shape"
          title={t("toolbar.addShape")}
          onClick={() => setAddMenuOpen(true)}
          style={sqToolBtn(addMenuOpen)}
        >
          <Icon name="plus" size={18} />
        </button>

        {false && (
          <button
            type="button"
            title={t("toolbar.multiSelect")}
            onClick={() => setMarqueeSelectMode((v) => !v)}
            style={sqToolBtn(marqueeSelectMode)}
          >
            <Icon
              name="marquee"
              size={18}
              accent={marqueeSelectMode ? "#FFFFFF" : accentBorder}
            />
          </button>
        )}

        <button
          type="button"
          title={t("toolbar.undo")}
          disabled={!histFlags.canUndo}
          onClick={handleUndo}
          style={{
            ...sqToolBtn(false),
            opacity: histFlags.canUndo ? 1 : 0.4,
          }}
        >
          <Icon name="undo" size={18} />
        </button>
        <button
          type="button"
          title={t("toolbar.redo")}
          disabled={!histFlags.canRedo}
          onClick={handleRedo}
          style={{
            ...sqToolBtn(false),
            opacity: histFlags.canRedo ? 1 : 0.4,
          }}
        >
          <Icon name="redo" size={18} />
        </button>
        <button
          type="button"
          title={t("toolbar.copyTitle")}
          aria-label={t("toolbar.copy")}
          disabled={selectedIds.length === 0}
          onClick={copySelected}
          style={{ ...sqToolBtn(false), opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
        >
          <Icon name="copy" size={18} />
        </button>
        <button
          type="button"
          title={t("toolbar.pasteTitle")}
          aria-label={t("toolbar.paste")}
          disabled={!hasClipboard}
          onClick={pasteSelected}
          style={{ ...sqToolBtn(false), opacity: hasClipboard ? 1 : 0.35, cursor: hasClipboard ? "pointer" : "default" }}
        >
          <Icon name="paste" size={18} />
        </button>
        <button
          type="button"
          title={t("toolbar.duplicateTitle")}
          aria-label={t("toolbar.duplicate")}
          disabled={selectedIds.length === 0}
          onClick={duplicateSelected}
          style={{ ...sqToolBtn(false), opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
        >
          <Icon name="duplicate" size={18} />
        </button>
      </div>

      <ObjectsTreePanel
        glass={glass}
        radius={radius}
        rSm={rSm}
        accent={accent}
        accentBorder={accentBorder}
        allObjects={allObjects}
        gridSizeCm={gridSizeCm}
        gridDepthCm={gridDepthCm}
        visibleListObjects={visibleListObjects}
        onOpenContextMenu={onOpenContextMenu}
        currentFolderId={currentFolderId}
        setCurrentFolderId={setCurrentFolderId}
        navigateFolderBack={navigateFolderBack}
        breadcrumbs={breadcrumbs}
        canGroupSelected={canGroupSelected}
        editingGroupState={editingGroupState}
        exitGroupIsolation={exitGroupIsolation}
        objectsCollapsed={objectsCollapsed}
        setObjectsCollapsed={setObjectsCollapsed}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        handleGroupSelected={handleGroupSelected}
        canUngroupSelected={canUngroupSelected}
        handleUngroupSelected={handleUngroupSelected}
        canSplitSelected={canSplitSelected}
        splitCount={splitCount}
        handleSplitSelected={handleSplitSelected}
        canUnifySelected={canUnifySelected}
        handleUnifySelected={handleUnifySelected}
        selectedObj={selectedObj}
        objectsListHeight={objectsListHeight}
        setObjectsListHeight={setObjectsListHeight}
        objectsPanelWidth={objectsPanelWidth}
        setObjectsPanelWidth={setObjectsPanelWidth}
        collapsedGroups={collapsedGroups}
        setCollapsedGroups={setCollapsedGroups}
        enterGroupIsolation={enterGroupIsolation}
        enterVectorEditor={enterVectorEditor}
        enterTextEditor={enterTextEditor}
        editingTextId={editingTextId}
        colorPopoverId={colorPopoverId}
        setColorPopoverId={setColorPopoverId}
        renamingId={renamingId}
        setRenamingId={setRenamingId}
        renameText={renameText}
        setRenameText={setRenameText}
        patchObject={patchObject}
        onLinkInstances={onLinkInstances}
        onRequestUnlinkInstance={onRequestUnlinkInstance}
        beginHistorySession={beginHistorySession}
        sceneRef={sceneRef}
        moveObjectInHierarchy={moveObjectInHierarchy}
        requestDeleteObjects={requestDeleteObjects}
        marqueeSelectMode={marqueeSelectMode}
        lengthUnit={lengthUnit}
        measurements={measurements}
        measureProportional={measureProportional}
        onToggleMeasureProportional={onToggleMeasureProportional}
        onScaleMeasurement={onScaleMeasurement}
        onToggleMeasurementVisible={onToggleMeasurementVisible}
        onDeleteMeasurement={onDeleteMeasurement}
        onClearMeasurements={onClearMeasurements}
        onFlashMeasurement={onFlashMeasurement}
      />
    </div>
  )
})
