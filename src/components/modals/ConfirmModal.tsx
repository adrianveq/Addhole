import * as React from "react"
import { ConfirmDialogState } from "../../types/editor"
import { useT } from "../../i18n/LanguageContext"
import { MODAL_WIDTH_SM, modalBackdrop } from "../../styles/uiStyles"

export function ConfirmModal({
  glass,
  radius,
  rSm,
  confirmDialog,
  onClose,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  confirmDialog: ConfirmDialogState
  onClose: () => void
}) {
  const t = useT()

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        className="addhole-modal-card addhole-modal-card--scroll"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: MODAL_WIDTH_SM,
          borderRadius: radius,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <strong style={{ fontSize: 15 }}>{confirmDialog.title}</strong>
        <p
          title={confirmDialog.message}
          style={{
            margin: 0,
            fontSize: 13,
            color: "#CBD5E1",
            lineHeight: 1.7,
            overflowWrap: "anywhere",
          }}
        >
          {confirmDialog.message}
          {confirmDialog.badges && confirmDialog.badges.length > 0 && (
            <>
              {" "}
              {confirmDialog.badges.map((badge, idx) => (
                <React.Fragment key={badge}>
                  {idx > 0 && ", "}
                  <span
                    style={{
                      fontWeight: 700,
                      color: "#FDBA74",
                    }}
                  >
                    {badge}
                  </span>
                </React.Fragment>
              ))}
            </>
          )}
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          {!confirmDialog.hideCancel && (
            <button
              type="button"
              onClick={onClose}
              style={{
                height: 32,
                padding: "0 12px",
                borderRadius: rSm,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "transparent",
                color: "#CBD5E1",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              {t("modal.cancel")}
            </button>
          )}
          <button
            type="button"
            onClick={confirmDialog.onConfirm}
            style={{
              height: 32,
              padding: "0 14px",
              borderRadius: rSm,
              border: "none",
              background: confirmDialog.confirmColor ?? "#DC2626",
              color: "#FFF",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {confirmDialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
