import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import { MODAL_WIDTH_SM, modalBackdrop, Z } from "../../styles/uiStyles"

export interface LinkConfirmPromptState {
  targetIds: string[]
  masterName: string
}

export interface UnlinkPromptState {
  objectId: string
  groupId: string
  count: number
}

export interface InstanceModalsProps {
  glass: React.CSSProperties
  rSm: number
  linkConfirmPrompt: LinkConfirmPromptState | null
  onCancelLink: () => void
  onConfirmLink: (targetIds: string[]) => void
  unlinkPrompt: UnlinkPromptState | null
  onCancelUnlink: () => void
  onUnlinkOne: (objectId: string) => void
  onUnlinkAll: (groupId: string) => void
}

export const InstanceModals = React.memo(function InstanceModals({
  glass,
  rSm,
  linkConfirmPrompt,
  onCancelLink,
  onConfirmLink,
  unlinkPrompt,
  onCancelUnlink,
  onUnlinkOne,
  onUnlinkAll,
}: InstanceModalsProps) {
  const t = useT()
  return (
    <>
      {linkConfirmPrompt && (
        <div
          className="addhole-modal-backdrop"
          style={{
            ...modalBackdrop,
            position: "fixed",
            zIndex: Z.modal,
            backgroundColor: "rgba(2, 6, 23, 0.65)",
          }}
          onClick={onCancelLink}
        >
          <div
            className="addhole-modal-card addhole-modal-card--scroll"
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              borderRadius: rSm + 4,
              padding: "18px 20px",
              width: MODAL_WIDTH_SM,
              maxWidth: "90vw",
              display: "flex",
              flexDirection: "column",
              gap: 12,
              boxShadow: "0 20px 40px rgba(0,0,0,0.45)",
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700, color: "#F8FAFC" }}>
              {t("modal.instance.linkTitle")}
            </div>
            <div style={{ fontSize: 12.5, color: "#CBD5E1", lineHeight: 1.45 }}>
              {t("modal.instance.linkBodyBefore")}{" "}
              <strong style={{ color: "#38BDF8" }}>
                {linkConfirmPrompt.masterName}
              </strong>{" "}
              {t("modal.instance.linkBodyAfter")}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 4,
              }}
            >
              <button
                type="button"
                onClick={onCancelLink}
                style={{
                  padding: "7px 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  backgroundColor: "transparent",
                  color: "#94A3B8",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {t("modal.cancel")}
              </button>
              <button
                type="button"
                onClick={() => onConfirmLink(linkConfirmPrompt.targetIds)}
                style={{
                  padding: "7px 14px",
                  borderRadius: rSm,
                  border: "1px solid rgba(56, 189, 248, 0.5)",
                  backgroundColor: "rgba(56, 189, 248, 0.2)",
                  color: "#E0F2FE",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t("modal.instance.linkConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {unlinkPrompt && (
        <div
          className="addhole-modal-backdrop"
          style={{
            ...modalBackdrop,
            position: "fixed",
            zIndex: Z.modal,
            backgroundColor: "rgba(2, 6, 23, 0.65)",
          }}
          onClick={onCancelUnlink}
        >
          <div
            className="addhole-modal-card addhole-modal-card--scroll"
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              borderRadius: rSm + 4,
              padding: "18px 20px",
              width: MODAL_WIDTH_SM,
              maxWidth: "90vw",
              display: "flex",
              flexDirection: "column",
              gap: 12,
              boxShadow: "0 20px 40px rgba(0,0,0,0.45)",
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700, color: "#F8FAFC" }}>
              {t("modal.instance.unlinkTitle", { count: unlinkPrompt.count })}
            </div>
            <div style={{ fontSize: 12.5, color: "#CBD5E1", lineHeight: 1.45 }}>
              {t("modal.instance.unlinkBody", { count: unlinkPrompt.count })}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                marginTop: 4,
              }}
            >
              <button
                type="button"
                onClick={() => onUnlinkOne(unlinkPrompt.objectId)}
                style={{
                  padding: "8px 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(56, 189, 248, 0.5)",
                  backgroundColor: "rgba(56, 189, 248, 0.16)",
                  color: "#E0F2FE",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t("modal.instance.unlinkOne")}
              </button>
              <button
                type="button"
                onClick={() => onUnlinkAll(unlinkPrompt.groupId)}
                style={{
                  padding: "8px 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(248, 113, 113, 0.45)",
                  backgroundColor: "rgba(248, 113, 113, 0.14)",
                  color: "#FEE2E2",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t("modal.instance.unlinkAll", { count: unlinkPrompt.count })}
              </button>
              <button
                type="button"
                onClick={onCancelUnlink}
                style={{
                  padding: "7px 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  backgroundColor: "transparent",
                  color: "#94A3B8",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {t("modal.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
})
