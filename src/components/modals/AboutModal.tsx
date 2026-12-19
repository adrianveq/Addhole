import * as React from "react"
import { APP_VERSION } from "../../constants/editorConfig"
import { FONT_LICENSE_ENTRIES, SIL_OFL_1_1_TEXT } from "../../data/fontLicenses"
import { useLanguage } from "../../i18n/LanguageContext"
import { ACCENT_GRADIENT, iconBtn, modalBackdrop } from "../../styles/uiStyles"
import { buildDiagnosticReport } from "../../utils/diagnostics"
import { Icon } from "../Icon"
import { ChangelogContent } from "./ChangelogModal"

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
  const [tab, setTab] = React.useState<"info" | "licenses" | "changelog">(initialTab)

  React.useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [copiedEmail, setCopiedEmail] = React.useState(false)
  const [copiedReport, setCopiedReport] = React.useState(false)
  const [hoveredAuthor, setHoveredAuthor] = React.useState(false)
  const [fbEmail, setFbEmail] = React.useState("")
  const [fbMessage, setFbMessage] = React.useState("")
  const [fbHoney, setFbHoney] = React.useState("")
  const [fbCooldownUntil, setFbCooldownUntil] = React.useState(0)
  const [fbStatus, setFbStatus] = React.useState<"idle" | "sending" | "sent" | "error">("idle")
  const [fbError, setFbError] = React.useState("")

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault()
    const message = fbMessage.trim()
    if (!message || fbStatus === "sending" || Date.now() < fbCooldownUntil) return
    if (fbHoney.trim()) {
      setFbStatus("sent")
      setFbMessage("")
      return
    }
    setFbStatus("sending")
    setFbError("")
    const report = buildDiagnosticReport({ uiLang: lang })
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: fbEmail.trim(),
          message,
          report,
          _honey: fbHoney,
        }),
      })
      if (res.ok) {
        setFbStatus("sent")
        setFbMessage("")
        setFbCooldownUntil(Date.now() + 20_000)
        return
      }
      if (res.status === 404 || res.status === 503) {
        const fsRes = await fetch("https://formsubmit.co/ajax/info.adivi@gmail.com", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            _subject: `Addhole Feedback (${APP_VERSION})`,
            _honey: fbHoney,
            email: fbEmail.trim() || "(not provided)",
            message,
            diagnostics: report,
          }),
        })
        if (fsRes.ok) {
          setFbStatus("sent")
          setFbMessage("")
          setFbCooldownUntil(Date.now() + 20_000)
          return
        }
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      setFbStatus("error")
      setFbError(data.error || t("modal.about.fbErrorGeneric"))
    } catch {
      setFbStatus("error")
      setFbError(t("modal.about.fbErrorGeneric"))
    }
  }

  return (
    <div onClick={onClose} style={modalBackdrop}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: 500,
          height: 500,
          maxHeight: "88vh",
          boxSizing: "border-box",
          borderRadius: radius,
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 14,
          userSelect: "text",
          WebkitUserSelect: "text",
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
            style={{
              flex: 1,
              minHeight: 0,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div
              style={{
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                fontSize: 12.5,
                color: "#CBD5E1",
                lineHeight: 1.5,
              }}
            >
              <div style={{ color: "#F1F5F9", fontWeight: 600 }}>
                {t("modal.about.headline")}
              </div>
              <div>{t("modal.about.body")}</div>
              <div>
                {(() => {
                  const tagline = t("modal.about.tagline")
                  const idx = tagline.indexOf("_holernie")
                  if (idx === -1) return tagline
                  return (
                    <>
                      {tagline.slice(0, idx)}
                      <span style={{ color: accentBorder }}>_</span>
                      {tagline.slice(idx + 1)}
                    </>
                  )
                })()}
              </div>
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
                  ? "rgba(255,255,255,0.04)"
                  : "rgba(0,0,0,0.55)",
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
              <div style={{ fontWeight: 700, color: "#F8FAFC" }}>
                Adrian Fałkowski - Adivi Studio
              </div>
            </a>
            <form
              id="adhole-about-feedback-form"
              onSubmit={handleSubmitFeedback}
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <input
                type="text"
                name="_honey"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={fbHoney}
                onChange={(e) => setFbHoney(e.target.value)}
                style={{ display: "none" }}
              />
              <input
                type="email"
                spellCheck={false}
                value={fbEmail}
                onChange={(e) => setFbEmail(e.target.value)}
                placeholder={t("modal.about.fbEmailPlaceholder")}
                style={{
                  width: "100%",
                  height: 32,
                  boxSizing: "border-box",
                  flexShrink: 0,
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.12)",
                  background: "rgba(0,0,0,0.4)",
                  color: "#F8FAFC",
                  padding: "0 10px",
                  fontSize: 12,
                  outline: "none",
                }}
              />
              <textarea
                required
                rows={3}
                spellCheck={false}
                value={fbMessage}
                onChange={(e) => {
                  setFbMessage(e.target.value)
                  if (fbStatus !== "idle" && fbStatus !== "sending") {
                    setFbStatus("idle")
                    setFbError("")
                  }
                }}
                placeholder={t("modal.about.fbDescPlaceholder")}
                style={{
                  width: "100%",
                  flex: 1,
                  minHeight: 64,
                  boxSizing: "border-box",
                  resize: "none",
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.12)",
                  background: "rgba(0,0,0,0.4)",
                  color: "#F8FAFC",
                  padding: "8px 10px",
                  fontSize: 12,
                  fontFamily: "inherit",
                  lineHeight: 1.4,
                  outline: "none",
                }}
              />
            </form>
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
            className="adivi-inspector-scroll"
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              overflowY: "auto",
              paddingRight: 4,
              fontSize: 12,
              color: "#CBD5E1",
              lineHeight: 1.45,
            }}
          >
            <div style={{ color: "#94A3B8" }}>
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
                  <div style={{ fontWeight: 700, color: "#F8FAFC" }}>
                    {entry.family}
                  </div>
                  <div style={{ fontSize: 11, color: "#94A3B8" }}>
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
                fontFamily: "var(--adivi-font-sans)",
                fontSize: 11,
                lineHeight: 1.45,
                color: "#94A3B8",
              }}
            >
              {SIL_OFL_1_1_TEXT}
            </pre>
            <div style={{ fontWeight: 700, color: "#F8FAFC", marginTop: 4 }}>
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
                  <div style={{ fontWeight: 700, color: "#F8FAFC" }}>
                    {lib.name}
                  </div>
                  <div style={{ fontSize: 11, color: "#94A3B8" }}>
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
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            minHeight: 32,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              fontSize: 11.5,
              color:
                fbStatus === "sent"
                  ? "#34D399"
                  : fbStatus === "error"
                    ? "#FCA5A5"
                    : "#94A3B8",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 4,
              minWidth: 0,
              flex: 1,
            }}
          >
            {tab === "info" && (fbStatus === "sent" || fbStatus === "error") ? (
              <span>{fbStatus === "sent" ? t("modal.about.fbSent") : fbError}</span>
            ) : (
              <>
                <span>{t("modal.about.reportBug")}</span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <a
                    href="mailto:adrian@adivi.pl"
                    style={{
                      color: "#CBD5E1",
                      textDecoration: "none",
                      fontWeight: 500,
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
                    <Icon name={copiedEmail ? "check" : "copy"} size={13} />
                  </button>
                </span>
              </>
            )}
          </div>
          {tab === "info" && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              {fbStatus === "error" && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(buildDiagnosticReport({ note: fbMessage }))
                      .then(() => {
                        setCopiedReport(true)
                        setTimeout(() => setCopiedReport(false), 1800)
                      })
                      .catch(() => {})
                  }}
                  style={{
                    height: 32,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: "1px solid rgba(255,255,255,0.16)",
                    background: "rgba(255,255,255,0.06)",
                    color: "#E2E8F0",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {copiedReport
                    ? t("modal.about.copied")
                    : t("modal.about.copyReport")}
                </button>
              )}
              <button
                type="submit"
                form="adhole-about-feedback-form"
                disabled={fbStatus === "sending" || !fbMessage.trim()}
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
                  cursor:
                    fbStatus === "sending" || !fbMessage.trim()
                      ? "not-allowed"
                      : "pointer",
                  opacity:
                    fbStatus === "sending" || !fbMessage.trim() ? 0.5 : 1,
                }}
              >
                {fbStatus === "sending"
                  ? t("modal.about.fbSending")
                  : t("modal.about.fbSend")}
              </button>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  )
}
