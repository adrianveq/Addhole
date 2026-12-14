import * as React from "react"
import { APP_VERSION } from "../../constants/editorConfig"
import { useT } from "../../i18n/LanguageContext"
import { iconBtn, modalBackdrop } from "../../styles/uiStyles"
import { Icon } from "../Icon"

export function AboutModal({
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
  const t = useT()
  const [copiedEmail, setCopiedEmail] = React.useState(false)
  const [hoveredAuthor, setHoveredAuthor] = React.useState(false)

  return (
    <div onClick={onClose} style={modalBackdrop}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: 400,
          borderRadius: radius,
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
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
              <div
                style={{
                  fontSize: 11.5,
                  color: accentBorder,
                  fontWeight: 700,
                }}
              >
                {APP_VERSION}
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
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 13,
            color: "#CBD5E1",
            lineHeight: 1.55,
          }}
        >
          <div style={{ color: "#F1F5F9", fontWeight: 600 }}>
            {t("modal.about.headline")}
          </div>
          <div>
            {t("modal.about.body")}
          </div>
          <div>{t("modal.about.tagline")}</div>
        </div>
        <a
          href="https://www.adivi.pl/"
          target="_blank"
          rel="noopener noreferrer"
          onMouseEnter={() => setHoveredAuthor(true)}
          onMouseLeave={() => setHoveredAuthor(false)}
          style={{
            padding: "10px 12px",
            borderRadius: rSm,
            backgroundColor: hoveredAuthor
              ? "rgba(255,255,255,0.04)"
              : "rgba(0,0,0,0.55)",
            border: "1px solid rgba(255,255,255,0.08)",
            fontSize: 12.5,
            display: "flex",
            flexDirection: "column",
            gap: 3,
            textDecoration: "none",
            cursor: "pointer",
            transition: "background-color 0.15s ease",
          }}
        >
          <div style={{ color: "#94A3B8", fontSize: 11.5 }}>
            {t("modal.about.createdBy")}
          </div>
          <div style={{ fontWeight: 700, color: "#F8FAFC" }}>
            Adrian Fałkowski - Adivi Studio
          </div>
        </a>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              fontSize: 11.5,
              color: "#94A3B8",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 4,
            }}
          >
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
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 32,
              padding: "0 16px",
              borderRadius: rSm,
              border: "none",
              background: accent,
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
