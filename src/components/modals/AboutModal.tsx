import * as React from "react"
import { APP_VERSION } from "../../constants/editorConfig"
import {
  FONT_LICENSE_ENTRIES,
  OPEN_SOURCE_LIBRARIES,
  SIL_OFL_1_1_TEXT,
} from "../../data/fontLicenses"
import { useLanguage } from "../../i18n/LanguageContext"
import { iconBtn, MODAL_WIDTH_LG, modalBackdrop } from "../../styles/uiStyles"
import { buildDiagnosticReport } from "../../utils/diagnostics"
import { Icon } from "../Icon"
import { ChangelogContent } from "./ChangelogModal"
import { PrivacyTabContent } from "./PrivacyTabContent"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

function renderAccentToken(
  text: string,
  color: string
): React.ReactNode {
  const plIdx = text.indexOf("_holerę")
  if (plIdx !== -1) {
    return (
      <>
        {text.slice(0, plIdx)}
        <span style={{ color }}>_</span>
        {text.slice(plIdx + 1)}
      </>
    )
  }
  const enIdx = text.indexOf("W-hole")
  if (enIdx !== -1) {
    return (
      <>
        {text.slice(0, enIdx + 1)}
        <span style={{ color }}>-</span>
        {text.slice(enIdx + 2)}
      </>
    )
  }
  return text
}

function renderBoldText(text: string): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*)/g)
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} style={{ color: "#E2E8F0", fontWeight: 600 }}>
          {token.slice(2, -2)}
        </strong>
      )
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>
  })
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
  initialTab?: "info" | "legal" | "changelog"
  onClose: () => void
  onOpenChangelog?: () => void
}) {
  const { lang, t } = useLanguage()
  const isPhoneLandscape = useIsPhoneLandscape()
  const [tab, setTab] = React.useState<"info" | "legal" | "changelog">(initialTab)

  React.useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [copiedEmail, setCopiedEmail] = React.useState(false)
  const [copiedReport, setCopiedReport] = React.useState(false)
  const [hoveredAuthor, setHoveredAuthor] = React.useState(false)
  const [hoveredOverview, setHoveredOverview] = React.useState(false)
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
        <div style={{ display: "flex", gap: 5, flexShrink: 0, flexWrap: "nowrap", minWidth: 0 }}>
          {(["info", "legal", "changelog"] as const).map((key) => {
            const active = tab === key
            const labelKey =
              key === "info"
                ? "modal.about.tabInfo"
                : key === "legal"
                  ? "modal.about.tabLegal"
                  : "modal.about.tabChangelog"
            return (
              <button
                key={key}
                type="button"
                title={t(labelKey)}
                onClick={() => setTab(key)}
                style={{
                  flex: "1 1 0",
                  minWidth: 0,
                  height: 28,
                  padding: "0 6px",
                  borderRadius: rSm,
                  border: active
                    ? `1px solid ${accentBorder}`
                    : "1px solid rgba(255,255,255,0.12)",
                  background: active
                    ? "rgba(13,148,136,0.22)"
                    : "rgba(255,255,255,0.04)",
                  color: active ? "#F8FAFC" : "#94A3B8",
                  fontSize: "clamp(10.5px, 2.9vw, 12px)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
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
                {renderAccentToken(t("modal.about.headline"), accentBorder)}
              </div>
              <div>{renderBoldText(t("modal.about.body"))}</div>
              <div>{renderBoldText(t("modal.about.body2"))}</div>
              <div>{renderBoldText(t("modal.about.body3"))}</div>
            </div>
            <div
              style={{
                flexShrink: 0,
                display: "flex",
                alignItems: "stretch",
                gap: 8,
              }}
            >
              <a
                href="https://www.adivi.pl/"
                target="_blank"
                rel="noopener noreferrer"
                onMouseEnter={() => setHoveredAuthor(true)}
                onMouseLeave={() => setHoveredAuthor(false)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "8px 12px",
                  borderRadius: rSm,
                  backgroundColor: hoveredAuthor
                    ? "rgba(255,255,255,0.065)"
                    : "rgba(255,255,255,0.035)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  fontSize: 12,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "center",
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
                  Adrian Fałkowski, Adivi Studio
                </div>
              </a>
              <a
                href={lang === "pl" ? "/start/index.html" : "/start/en/index.html"}
                onMouseEnter={() => setHoveredOverview(true)}
                onMouseLeave={() => setHoveredOverview(false)}
                style={{
                  flexShrink: 0,
                  padding: "8px 14px",
                  borderRadius: rSm,
                  backgroundColor: hoveredOverview
                    ? "rgba(255,255,255,0.065)"
                    : "rgba(255,255,255,0.035)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  color: "#E2E8F0",
                  fontSize: 12,
                  fontWeight: 700,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  transition: "background-color 0.15s ease",
                }}
              >
                {lang === "pl" ? "Strona projektu" : "Overview"}
              </a>
            </div>
            <div
              style={{
                marginTop: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                flexShrink: 0,
                paddingTop: 8,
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
          </div>
        ) : tab === "changelog" ? (
          <ChangelogContent
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            paddingRight={4}
          />
        ) : (
          <PrivacyTabContent
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
          >
            <div
              style={{
                marginTop: 6,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                fontSize: 12,
                color: "#B4C0D0",
                lineHeight: 1.45,
                flexShrink: 0,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12.5, color: "#E2E8F0" }}>
                {t("modal.about.tabLicenses")}
              </div>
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
                    <div style={{ fontWeight: 600, color: "#E2E8F0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span>{entry.family}</span>
                      {entry.license && (
                        <span style={{ fontSize: 10, fontWeight: 600, color: accentBorder }}>
                          {entry.license}
                        </span>
                      )}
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
                {OPEN_SOURCE_LIBRARIES.map((lib) => (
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
                      {lib.url ? (
                        <a
                          href={lib.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: "#E2E8F0", textDecoration: "underline", textDecorationColor: "rgba(255,255,255,0.28)" }}
                        >
                          {lib.name}
                        </a>
                      ) : (
                        lib.name
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "#B4C0D0" }}>
                      {lib.license}
                      {lib.note ? ` · ${lib.note}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </PrivacyTabContent>
        )}
      </div>
    </div>
  )
}
