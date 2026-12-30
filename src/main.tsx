import * as React from "react"
import { createRoot } from "react-dom/client"
import { AddHoleModelViewer } from "./App"
import { ErrorBoundary } from "./components/ErrorBoundary"
import { LanguageProvider } from "./i18n/LanguageContext"
import { installGlobalErrorListeners } from "./utils/diagnostics"
import { initAnalytics } from "./utils/analytics"
import "./styles.css"

installGlobalErrorListeners()
initAnalytics()

window.addEventListener("vite:preloadError", (event) => {
  try {
    const key = "addhole-chunk-reload-at"
    const last = Number(sessionStorage.getItem(key) || "0")
    const now = Date.now()
    if (!Number.isFinite(last) || now - last > 15_000) {
      sessionStorage.setItem(key, String(now))
      event.preventDefault()
      window.location.reload()
    }
  } catch {
    // Ignore sessionStorage restrictions
  }
})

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

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <LanguageProvider>
        <AddHoleModelViewer />
      </LanguageProvider>
    </ErrorBoundary>
  </React.StrictMode>
)
