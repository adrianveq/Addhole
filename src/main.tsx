import * as React from "react"
import { createRoot } from "react-dom/client"
import { Adivi3DModelViewer } from "./App"
import { ErrorBoundary } from "./components/ErrorBoundary"
import { LanguageProvider } from "./i18n/LanguageContext"
import { installGlobalErrorListeners } from "./utils/diagnostics"
import "./styles.css"

installGlobalErrorListeners()

if ("serviceWorker" in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // The app remains usable when service-worker registration is unavailable.
      })
    })
  } else {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister()
      }
    }).catch(() => {})
  }
}

const params = new URLSearchParams(window.location.search)
const modelUrl = params.get("model") || undefined
const modelName = params.get("name") || undefined
const bgColor = params.get("bg") || undefined
const accentColor = params.get("accent") || undefined
const accentBorder = params.get("accentBorder") || undefined

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <LanguageProvider>
        <Adivi3DModelViewer
          colors={{
            bgColor,
            accentColor,
            accentBorder,
          }}
          initialModel={modelUrl ? { file: modelUrl, name: modelName } : undefined}
        />
      </LanguageProvider>
    </ErrorBoundary>
  </React.StrictMode>
)
