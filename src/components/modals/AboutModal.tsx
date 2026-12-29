import * as React from "react"
import { APP_VERSION } from "../../constants/editorConfig"
import { FONT_LICENSE_ENTRIES, SIL_OFL_1_1_TEXT } from "../../data/fontLicenses"
import { useLanguage } from "../../i18n/LanguageContext"
import { iconBtn, MODAL_WIDTH_LG, modalBackdrop } from "../../styles/uiStyles"
import { buildDiagnosticReport } from "../../utils/diagnostics"
import { Icon } from "../Icon"
import { ChangelogContent } from "./ChangelogModal"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

function renderAccentUnderscore(
  text: string,
  token: string,
  color: string
): React.ReactNode {
  const idx = text.indexOf(token)
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <span style={{ color }}>_</span>
      {text.slice(idx + 1)}
    </>
  )
}

export function AboutModal({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  initialTab = "info",
  onClose,
  onOpenChangelog,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  initialTab?: "info" | "licenses" | "changelog"
  onClose: () => void
  onOpenChangelog?: () => void
}) {
  const { lang, t } = useLanguage()
  const isPhoneLandscape = useIsPhoneLandscape()
  const [tab, setTab] = React.useState<"info" | "licenses" | "changelog">(initialTab)

  React.useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [copiedEmail, setCopiedEmail] = React.useState(false)
  const [copiedReport, setCopiedReport] = React.useState(false)
  const [hoveredAuthor, setHoveredAuthor] = React.useState(false)
  const [hoveredDiag, setHoveredDiag] = React.useState(false)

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
          padding: isPhoneLandscape ? "12px 14px" : 20,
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
            alignItems: "flex-start",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 44,
                height: 44,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <img
                src="/addhole-logo-128.png"
                alt=""
                width={44}
                height={44}
                style={{
                  display: "block",
                  borderRadius: 6,
                  objectFit: "cover",
                }}
              />
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 800 }}>Addhole</div>
              <button
                type="button"
                onClick={() => {
                  setTab("changelog")
                  onOpenChangelog?.()
                }}
                title={t("modal.changelog.openHint")}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  margin: 0,
                  cursor: "pointer",
                  fontSize: 11.5,
                  color: accentBorder,
                  fontWeight: 700,
                  display: "block",
                  textAlign: "left",
                }}
              >
                {APP_VERSION}
              </button>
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
        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          {(["info", "licenses", "changelog"] as const).map((key) => {
            const active = tab === key
            const labelKey =
              key === "info"
                ? "modal.about.tabInfo"
                : key === "licenses"
                  ? "modal.about.tabLicenses"
                  : "modal.about.tabChangelog"
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                style={{
                  height: 28,
                  padding: "0 12px",
                  borderRadius: rSm,
                  border: active
                    ? `1px solid ${accentBorder}`
                    : "1px solid rgba(255,255,255,0.12)",
                  background: active
                    ? "rgba(13,148,136,0.22)"
                    : "rgba(255,255,255,0.04)",
                  color: active ? "#F8FAFC" : "#94A3B8",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {t(labelKey)}
              </button>
            )
          })}
        </div>
        {tab === "info" ? (
          <div
            className="addhole-inspector-scroll"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              overscrollBehavior: "contain",
              paddingRight: 4,
              display: "flex",
              flexDirection: "column",
              gap: isPhoneLandscape ? 8 : 12,
            }}
          >
            <div
              style={{
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: 12.5,
                color: "#B4C0D0",
                lineHeight: 1.5,
              }}
            >
              <div style={{ color: "#E2E8F0", fontWeight: 700, fontSize: 13 }}>
                {renderAccentUnderscore(
                  t("modal.about.headline"),
                  "_holerę",
                  accentBorder
                )}
              </div>
              <div>{t("modal.about.body")}</div>
              <div>{t("modal.about.body2")}</div>
            </div>
            <a
              href="https://www.adivi.pl/"
              target="_blank"
              rel="noopener noreferrer"
              onMouseEnter={() => setHoveredAuthor(true)}
              onMouseLeave={() => setHoveredAuthor(false)}
              style={{
                flexShrink: 0,
                padding: "8px 12px",
                borderRadius: rSm,
                backgroundColor: hoveredAuthor
                  ? "rgba(255,255,255,0.065)"
                  : "rgba(255,255,255,0.035)",
                border: "1px solid rgba(255,255,255,0.08)",
                fontSize: 12,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                textDecoration: "none",
                cursor: "pointer",
                transition: "background-color 0.15s ease",
              }}
            >
              <div style={{ color: "#94A3B8", fontSize: 11 }}>
                {t("modal.about.createdBy")}
              </div>
              <div style={{ fontWeight: 700, color: "#E2E8F0" }}>
                Adrian Fałkowski - Adivi Studio
              </div>
            </a>
          </div>
        ) : tab === "changelog" ? (
          <ChangelogContent
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            paddingRight={4}
          />
        ) : (
          <div
            className="addhole-inspector-scroll"
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              overflowY: "auto",
              paddingRight: 4,
              fontSize: 12,
              color: "#B4C0D0",
              lineHeight: 1.45,
            }}
          >
            <div style={{ color: "#B4C0D0" }}>
              {t("modal.about.licensesIntro")}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              {FONT_LICENSE_ENTRIES.map((entry) => (
                <div
                  key={entry.family}
                  style={{
                    padding: "6px 8px",
                    borderRadius: rSm,
                    background: "rgba(255,255,255,0.035)",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <div style={{ fontWeight: 600, color: "#E2E8F0" }}>
                    {entry.family}
                  </div>
                  <div style={{ fontSize: 11, color: "#B4C0D0" }}>
                    {entry.copyright}
                    {entry.reservedName
                      ? ` · Reserved Font Name: ${entry.reservedName}`
                      : ""}
                  </div>
                </div>
              ))}
            </div>
            <pre
              style={{
                margin: 0,
                padding: 10,
                borderRadius: rSm,
                background: "rgba(255,255,255,0.035)",
                border: "1px solid rgba(255,255,255,0.08)",
                whiteSpace: "pre-wrap",
                fontFamily: "var(--addhole-font-sans)",
                fontSize: 11,
                lineHeight: 1.45,
                color: "#B4C0D0",
              }}
            >
              {SIL_OFL_1_1_TEXT}
            </pre>
            <div style={{ fontWeight: 600, color: "#E2E8F0", marginTop: 4 }}>
              {t("modal.about.librariesTitle")}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              {[
                { name: "Three.js", license: "MIT License" },
                { name: "manifold-3d", license: "Apache License 2.0" },
                { name: "three-bvh-csg & three-mesh-bvh", license: "MIT License" },
                { name: "opentype.js", license: "MIT License" },
                { name: "fflate", license: "MIT License" },
                { name: "React", license: "MIT License" },
              ].map((lib) => (
                <div
                  key={lib.name}
                  style={{
                    padding: "6px 8px",
                    borderRadius: rSm,
                    background: "rgba(255,255,255,0.035)",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <div style={{ fontWeight: 600, color: "#E2E8F0" }}>
                    {lib.name}
                  </div>
                  <div style={{ fontSize: 11, color: "#B4C0D0" }}>
                    {lib.license}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {tab === "info" && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                fontSize: 13,
                color: "#B4C0D0",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexWrap: "wrap",
                gap: 6,
                minHeight: 22,
              }}
            >
              <span>{t("modal.about.reportBug")}</span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <a
                  href="mailto:adrian@adivi.pl"
                  style={{
                    color: "#E2E8F0",
                    textDecoration: "none",
                    fontWeight: 600,
                  }}
                >
                  adrian@adivi.pl
                </a>
                <button
                  type="button"
                  title={
                    copiedEmail
                      ? t("modal.about.copied")
                      : t("modal.about.copyEmail")
                  }
                  onClick={() => {
                    navigator.clipboard?.writeText("adrian@adivi.pl")
                    setCopiedEmail(true)
                    setTimeout(() => setCopiedEmail(false), 1800)
                  }}
                  style={{
                    padding: 2,
                    border: "none",
                    background: "transparent",
                    color: copiedEmail ? accentBorder : "#94A3B8",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                >
                  <Icon name={copiedEmail ? "check" : "copy"} size={14} />
                </button>
              </span>
            </div>
            <button
              type="button"
              onMouseEnter={() => setHoveredDiag(true)}
              onMouseLeave={() => setHoveredDiag(false)}
              title={
                copiedReport
                  ? t("modal.about.copied")
                  : t("modal.about.diagnosticsHint")
              }
              onClick={() => {
                navigator.clipboard
                  ?.writeText(buildDiagnosticReport({ uiLang: lang }))
                  .then(() => {
                    setCopiedReport(true)
                    setTimeout(() => setCopiedReport(false), 1800)
                  })
                  .catch(() => {})
              }}
              style={{
                width: "100%",
                height: 36,
                padding: "0 14px",
                boxSizing: "border-box",
                borderRadius: rSm,
                border: copiedReport
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.08)",
                backgroundColor: copiedReport
                  ? "rgba(13,148,136,0.18)"
                  : hoveredDiag
                    ? "rgba(255,255,255,0.065)"
                    : "rgba(255,255,255,0.035)",
                color: copiedReport ? accentBorder : "#E2E8F0",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 7,
                transition: "background-color 0.15s ease",
              }}
            >
              <Icon name={copiedReport ? "check" : "copy"} size={14} />
              <span>
                {copiedReport
                  ? t("modal.about.copied")
                  : t("modal.about.copyReport")}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
