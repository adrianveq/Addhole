import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import type { TranslationKey } from "../../i18n/translations"

interface ShortcutRow {
  keys: string
  label: TranslationKey
}

interface ShortcutGroup {
  title: TranslationKey
  rows: ShortcutRow[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "shortcuts.group.transform",
    rows: [
      { keys: "T / A", label: "shortcuts.transform" },
      { keys: "M / G", label: "shortcuts.move" },
      { keys: "R", label: "shortcuts.rotate" },
      { keys: "S", label: "shortcuts.scale" },
      { keys: "X / Y / Z", label: "shortcuts.lockAxis" },
      { keys: "Shift + X / Y / Z", label: "shortcuts.lockPlane" },
      { keys: "D", label: "shortcuts.drop" },
      { keys: "L", label: "shortcuts.layOnFace" },
      { keys: "← ↑ ↓ →", label: "shortcuts.nudge" },
    ],
  },
  {
    title: "shortcuts.group.modeling",
    rows: [
      { keys: "B", label: "shortcuts.bevel" },
      { keys: "C", label: "shortcuts.cut" },
      { keys: "O", label: "shortcuts.hollow" },
      { keys: "I", label: "shortcuts.inflate" },
      { keys: "E", label: "shortcuts.deform" },
      { keys: "U", label: "shortcuts.measure" },
      { keys: "Q", label: "shortcuts.toggleHole" },
      { keys: "Shift + A", label: "shortcuts.addShape" },
    ],
  },
  {
    title: "shortcuts.group.view",
    rows: [
      { keys: "/", label: "shortcuts.solo" },
      { keys: "H", label: "shortcuts.hide" },
      { keys: "Alt + H", label: "shortcuts.unhideAll" },
      { keys: "Ctrl + G", label: "shortcuts.group" },
      { keys: "Ctrl + Shift + G", label: "shortcuts.ungroup" },
      { keys: "Tab", label: "shortcuts.isolateGroup" },
      { keys: "F", label: "shortcuts.focus" },
      { keys: "P", label: "shortcuts.ortho" },
    ],
  },
  {
    title: "shortcuts.group.edit",
    rows: [
      { keys: "Ctrl + D", label: "shortcuts.duplicate" },
      { keys: "Shift + D", label: "shortcuts.powerDuplicate" },
      { keys: "Ctrl + Z / Y", label: "shortcuts.undoRedo" },
      { keys: "Ctrl + C / X / V", label: "shortcuts.clipboard" },
      { keys: "Ctrl + A", label: "shortcuts.selectAll" },
      { keys: "Del", label: "shortcuts.delete" },
      { keys: "?", label: "shortcuts.cheatsheet" },
      { keys: "Esc", label: "shortcuts.escape" },
    ],
  },
]

export function ShortcutsTabContent({ accentBorder }: { accentBorder: string }) {
  const t = useT()

  return (
    <div
      className="addhole-inspector-scroll"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        overscrollBehavior: "contain",
        paddingRight: 4,
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(235px, 1fr))",
        gap: 12,
        alignContent: "start",
      }}
    >
      {SHORTCUT_GROUPS.map((group) => (
        <section
          key={group.title}
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 8,
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: accentBorder,
              marginBottom: 2,
            }}
          >
            {t(group.title)}
          </div>
          {group.rows.map((row) => (
            <div
              key={row.label}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: "#CBD5E1",
              }}
            >
              <span>{t(row.label)}</span>
              <kbd
                style={{
                  fontFamily: "inherit",
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: "#F8FAFC",
                  background: "rgba(15,23,42,0.8)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  borderRadius: 4,
                  padding: "2px 6px",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                {row.keys}
              </kbd>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
