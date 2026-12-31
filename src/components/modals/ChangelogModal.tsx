import * as React from "react"
import changelogRaw from "../../../CHANGELOG.md?raw"
import changelogPlRaw from "../../../CHANGELOG.pl.md?raw"
import { APP_VERSION } from "../../constants/editorConfig"
import { useLanguage } from "../../i18n/LanguageContext"
import { ACCENT_GRADIENT, iconBtn, MODAL_WIDTH_LG, modalBackdrop } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"
import { formatChangelogItemForUser } from "../../utils/changelogFormat"

interface ChangelogSection {
  heading: string
  items: string[]
}

interface ChangelogEntry {
  version: string
  date?: string
  sections: ChangelogSection[]
}

interface ChangelogDateGroup {
  key: string
  date?: string
  label: string
  entries: ChangelogEntry[]
}

const SECTION_HEADING_PL: Record<string, string> = {
  added: "Dodano",
  changed: "Zmieniono",
  fixed: "Poprawiono",
  removed: "Usunięto",
  deprecated: "Wycofano",
  security: "Bezpieczeństwo",
}

function translateSectionHeading(heading: string, lang: string): string {
  if (lang !== "pl" || !heading) return heading
  return SECTION_HEADING_PL[heading.toLowerCase()] ?? heading
}

function parseChangelog(raw: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let currentEntry: ChangelogEntry | null = null
  let currentSection: ChangelogSection | null = null

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    const versionMatch = line.match(/^##\s+\[([^\]]+)\](?:\s*-\s*(.+))?$/)
    if (versionMatch) {
      if (currentEntry && currentEntry.sections.some((s) => s.items.length > 0)) {
        entries.push(currentEntry)
      }
      currentEntry = {
        version: versionMatch[1].trim(),
        date: versionMatch[2]?.trim(),
        sections: [],
      }
      currentSection = null
      continue
    }

    if (!currentEntry) continue

    const sectionMatch = line.match(/^###\s+(.+)$/)
    if (sectionMatch) {
      currentSection = {
        heading: sectionMatch[1].trim(),
        items: [],
      }
      currentEntry.sections.push(currentSection)
      continue
    }

    const itemMatch = line.match(/^\s*-\s+(.+)$/)
    if (itemMatch) {
      if (!currentSection) {
        currentSection = { heading: "", items: [] }
        currentEntry.sections.push(currentSection)
      }
      currentSection.items.push(itemMatch[1].trim())
    }
  }

  if (currentEntry && currentEntry.sections.some((s) => s.items.length > 0)) {
    entries.push(currentEntry)
  }

  return entries
}

function groupEntriesByDate(entries: ChangelogEntry[]): ChangelogDateGroup[] {
  const groups: ChangelogDateGroup[] = []
  const byKey = new Map<string, ChangelogDateGroup>()

  for (const entry of entries) {
    const key = entry.date || entry.version
    let group = byKey.get(key)
    if (!group) {
      group = {
        key,
        date: entry.date,
        label: `v${entry.version}`,
        entries: [],
      }
      byKey.set(key, group)
      groups.push(group)
    }
    group.entries.push(entry)
  }

  for (const group of groups) {
    if (group.entries.length > 1) {
      const newest = group.entries[0].version
      const oldest = group.entries[group.entries.length - 1].version
      group.label = `v${oldest} - v${newest}`
    }
  }

  return groups
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} style={{ color: "#E2E8F0", fontWeight: 600 }}>
          {token.slice(2, -2)}
        </strong>
      )
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          style={{
            fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
            fontSize: "0.9em",
            padding: "1px 4px",
            borderRadius: 4,
            backgroundColor: "rgba(148,163,184,0.14)",
            color: "#CBD5E1",
          }}
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>
  })
}

function ChangelogEntryBody({
  sections,
  accentBorder,
  lang,
  showTechnical,
}: {
  sections: ChangelogSection[]
  accentBorder: string
  lang: string
  showTechnical: boolean
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {sections.map((section, sIdx) => (
        <div key={sIdx} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {section.heading && (
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: accentBorder,
              }}
            >
              {translateSectionHeading(section.heading, lang)}
            </div>
          )}
          <ul
            style={{
              margin: 0,
              paddingLeft: 16,
              display: "flex",
              flexDirection: "column",
              gap: 5,
              fontSize: 12.5,
              lineHeight: 1.55,
              color: "#B4C0D0",
            }}
          >
            {section.items.map((item, iIdx) => (
              <li key={iIdx}>
                {renderInlineMarkdown(
                  showTechnical ? item : formatChangelogItemForUser(item)
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

export function ChangelogContent({
  rSm,
  accent,
  accentBorder,
  paddingRight = 8,
}: {
  rSm: number
  accent: string
  accentBorder: string
  paddingRight?: number
}) {
  const { lang, t } = useLanguage()
  const entries = React.useMemo(() => {
    const enEntries = parseChangelog(changelogRaw)
    if (lang !== "pl") return enEntries
    const plByVersion = new Map(
      parseChangelog(changelogPlRaw).map((entry) => [entry.version, entry])
    )
    return enEntries.map((entry) => plByVersion.get(entry.version) ?? entry)
  }, [lang])

  const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>({})
  const [showTechnical, setShowTechnical] = React.useState(false)

  const latest = entries[0] ?? null
  const olderGroups = React.useMemo(
    () => groupEntriesByDate(entries.slice(1)),
    [entries]
  )

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <div
      className="addhole-changelog-scroll"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        paddingRight,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {!latest ? (
        <div style={{ fontSize: 13, color: "#94A3B8", padding: "12px 0" }}>
          {t("modal.changelog.empty")}
        </div>
          ) : (
            <>
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: rSm,
                  backgroundColor: "rgba(255,255,255,0.05)",
                  border: `1px solid ${accentBorder}40`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: "#F8FAFC",
                      }}
                    >
                      v{latest.version}
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 999,
                        backgroundColor: `${accent}33`,
                        border: `1px solid ${accentBorder}66`,
                        color: accentBorder,
                      }}
                    >
                      {t("modal.changelog.latest")}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      data-testid="changelog-technical-toggle"
                      aria-pressed={showTechnical}
                      onClick={() => setShowTechnical((v) => !v)}
                      style={{
                        height: 22,
                        padding: "0 8px",
                        borderRadius: 999,
                        border: `1px solid ${showTechnical ? accentBorder : "rgba(255,255,255,0.16)"}`,
                        backgroundColor: showTechnical ? `${accent}33` : "rgba(255,255,255,0.04)",
                        color: showTechnical ? "#F8FAFC" : "#94A3B8",
                        fontSize: 10.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {t("modal.changelog.technicalToggle")}
                    </button>
                    {latest.date && (
                      <span
                        style={{
                          fontSize: 11.5,
                          color: "#94A3B8",
                          fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                        }}
                      >
                        {latest.date}
                      </span>
                    )}
                  </div>
                </div>
                <ChangelogEntryBody
                  sections={latest.sections}
                  accentBorder={accentBorder}
                  lang={lang}
                  showTechnical={showTechnical}
                />
              </div>

              {olderGroups.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: "#64748B",
                      padding: "2px 2px 0",
                    }}
                  >
                    {t("modal.changelog.olderVersions")}
                  </div>
                  {olderGroups.map((group) => {
                    const isOpen = !!expandedGroups[group.key]
                    const isMulti = group.entries.length > 1
                    return (
                      <div
                        key={group.key}
                        style={{
                          borderRadius: rSm,
                          backgroundColor: "rgba(255,255,255,0.035)",
                          border: "1px solid rgba(255,255,255,0.08)",
                          overflow: "hidden",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.key)}
                          style={{
                            width: "100%",
                            padding: "9px 12px",
                            border: "none",
                            background: "transparent",
                            color: "#CBD5E1",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            textAlign: "left",
                          }}
                        >
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 7,
                              fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                              fontSize: 12.5,
                              fontWeight: 600,
                            }}
                          >
                            <Icon
                              name={isOpen ? "chevron-down" : "chevron-right"}
                              size={14}
                            />
                            {group.label}
                          </span>
                          {group.date && (
                            <span
                              style={{
                                fontSize: 11,
                                color: "#94A3B8",
                                fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                              }}
                            >
                              {group.date}
                            </span>
                          )}
                        </button>
                        {isOpen && (
                          <div
                            style={{
                              padding: "10px 12px 12px",
                              borderTop: "1px solid rgba(255,255,255,0.06)",
                              display: "flex",
                              flexDirection: "column",
                              gap: 12,
                            }}
                          >
                            {group.entries.map((entry, idx) => (
                              <div
                                key={entry.version}
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 8,
                                  paddingTop: idx > 0 ? 10 : 0,
                                  borderTop:
                                    idx > 0
                                      ? "1px solid rgba(255,255,255,0.06)"
                                      : undefined,
                                }}
                              >
                                {isMulti && (
                                  <div
                                    style={{
                                      fontFamily:
                                        '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                      color: "#CBD5E1",
                                    }}
                                  >
                                    v{entry.version}
                                  </div>
                                )}
                                <ChangelogEntryBody
                                  sections={entry.sections}
                                  accentBorder={accentBorder}
                                  lang={lang}
                                  showTechnical={showTechnical}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
  )
}

export function ChangelogModal({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  onClose,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  onClose: () => void
}) {
  const { t } = useLanguage()
  const isPhoneLandscape = useIsPhoneLandscape()

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        className="addhole-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: MODAL_WIDTH_LG,
          height: isPhoneLandscape ? "calc(100dvh - 16px)" : 500,
          maxHeight: isPhoneLandscape ? "calc(100dvh - 16px)" : "88dvh",
          boxSizing: "border-box",
          borderRadius: radius,
          padding: isPhoneLandscape ? "12px 6px 12px 14px" : "20px 8px 20px 20px",
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 8 : 14,
          userSelect: "text",
          WebkitUserSelect: "text",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            paddingRight: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img
              src="/addhole-logo-128.png"
              alt=""
              width={32}
              height={32}
              style={{
                display: "block",
                borderRadius: 6,
                objectFit: "cover",
              }}
            />
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 800, color: "#F8FAFC" }}>
                {t("modal.changelog.title")}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: accentBorder,
                  fontWeight: 700,
                  fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                }}
              >
                Addhole {APP_VERSION}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={iconBtn("#94A3B8")}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <ChangelogContent rSm={rSm} accent={accent} accentBorder={accentBorder} />

        <div style={{ display: "flex", justifyContent: "flex-end", paddingRight: 12, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 32,
              padding: "0 16px",
              borderRadius: rSm,
              border: "none",
              backgroundColor: accent,
              backgroundImage: ACCENT_GRADIENT,
              color: "#FFF",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {t("modal.close")}
          </button>
        </div>
      </div>
    </div>
  )
}
