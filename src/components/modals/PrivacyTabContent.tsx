import * as React from "react"
import { useLanguage } from "../../i18n/LanguageContext"
import {
  isAnalyticsEnabled,
  setAnalyticsEnabled,
} from "../../utils/analytics"

export function PrivacyTabContent({
  rSm,
  accent,
  accentBorder,
  children,
}: {
  rSm: number
  accent: string
  accentBorder: string
  children?: React.ReactNode
}) {
  const { t } = useLanguage()
  const [analyticsOn, setAnalyticsOn] = React.useState(() =>
    isAnalyticsEnabled()
  )

  const handleToggleAnalytics = () => {
    const next = !analyticsOn
    setAnalyticsEnabled(next)
    setAnalyticsOn(next)
  }

  const cardStyle: React.CSSProperties = {
    padding: "9px 11px",
    borderRadius: rSm,
    background: "rgba(255,255,255,0.035)",
    border: "1px solid rgba(255,255,255,0.08)",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    flexShrink: 0,
  }

  const headingStyle: React.CSSProperties = {
    fontWeight: 700,
    fontSize: 12,
    color: "#E2E8F0",
  }

  const bodyStyle: React.CSSProperties = {
    fontSize: 11.5,
    color: "#B4C0D0",
    lineHeight: 1.48,
  }

  return (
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
        gap: 8,
      }}
    >
      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.controllerTitle")}</div>
        <div style={bodyStyle}>
          <div style={{ color: "#CBD5E1", fontWeight: 500 }}>
            Adivi Adrian Fałkowski
          </div>
          <div>{t("modal.privacy.controllerAddress")}</div>
          <div>NIP: 8792706894</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 2 }}>
            <a
              href="https://www.adivi.pl/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: accentBorder, textDecoration: "none", fontWeight: 600 }}
            >
              adivi.pl
            </a>
          </div>
        </div>
      </div>

      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.localTitle")}</div>
        <div style={bodyStyle}>{t("modal.privacy.localBody")}</div>
      </div>

      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.storageTitle")}</div>
        <div style={bodyStyle}>{t("modal.privacy.storageBody")}</div>
      </div>

      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.statsTitle")}</div>
        <div style={bodyStyle}>{t("modal.privacy.statsBody")}</div>
        <div style={{ ...bodyStyle, fontStyle: "italic", color: "#94A3B8" }}>
          {t("modal.privacy.ccpaNote")}
        </div>
        <label
          style={{
            marginTop: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "7px 9px",
            borderRadius: Math.max(4, rSm - 1),
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.08)",
            cursor: "pointer",
            userSelect: "none",
          }}
        >
          <span style={{ fontSize: 11.5, color: "#E2E8F0", fontWeight: 600 }}>
            {t("modal.privacy.analyticsToggle")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={analyticsOn}
            aria-label={t("modal.privacy.analyticsToggle")}
            onClick={handleToggleAnalytics}
            style={{
              width: 36,
              height: 20,
              borderRadius: 999,
              border: `1px solid ${analyticsOn ? accentBorder : "rgba(255,255,255,0.2)"}`,
              background: analyticsOn ? accent : "rgba(255,255,255,0.12)",
              padding: 2,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: analyticsOn ? "flex-end" : "flex-start",
              flexShrink: 0,
              transition: "background-color 0.15s ease, border-color 0.15s ease",
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                background: "#FFFFFF",
                display: "block",
              }}
            />
          </button>
        </label>
        <div style={{ fontSize: 10.5, color: "#94A3B8" }}>
          {analyticsOn
            ? t("modal.privacy.analyticsOnHint")
            : t("modal.privacy.analyticsOffHint")}
        </div>
      </div>

      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.thirdPartyTitle")}</div>
        <ul
          style={{
            ...bodyStyle,
            margin: "2px 0 0",
            paddingLeft: 16,
            display: "flex",
            flexDirection: "column",
            gap: 3,
          }}
        >
          <li>{t("modal.privacy.tpVercel")}</li>
          <li>{t("modal.privacy.tpUmami")}</li>
          <li>{t("modal.privacy.tpEmail")}</li>
        </ul>
      </div>

      <div style={cardStyle}>
        <div style={headingStyle}>{t("modal.privacy.termsTitle")}</div>
        <div style={bodyStyle}>{t("modal.privacy.ownershipBody")}</div>
        <div style={bodyStyle}>{t("modal.privacy.disclaimerBody")}</div>
      </div>

      {children}
    </div>
  )
}
