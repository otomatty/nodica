import { createRoot } from "react-dom/client"
import { App } from "./App"
import "./styles.css"
import "./classic.css"

history.scrollRestoration = "manual"
createRoot(document.getElementById("root")!).render(<App />)

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener(
    "load",
    () => {
      void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // A blocked service worker does not affect online editing.
      })
    },
    { once: true },
  )
}
