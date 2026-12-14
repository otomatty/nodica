// "online" may fire before the network is actually usable, or before this
// script starts. Check an uncached public resource before reloading the page.
let timer
let checking = false
let delay = 500
async function reconnect() {
  if (!navigator.onLine || checking) return
  checking = true
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch("/manifest.webmanifest?reconnect", {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: controller.signal,
    })
    if (response.ok && (await response.json()).id === "/" && navigator.onLine) {
      location.reload()
      return
    }
  } catch {
    // The OS can report an active network during a captive portal or outage.
  } finally {
    clearTimeout(timeout)
    checking = false
  }
  timer = setTimeout(reconnect, delay)
  delay = Math.min(20_000, delay * 2)
}
function schedule() {
  clearTimeout(timer)
  delay = 500
  timer = setTimeout(reconnect, 350)
}
if (!["/offline", "/offline.html"].includes(location.pathname)) {
  window.addEventListener("online", schedule)
  if (navigator.onLine) schedule()
}
document.querySelector("button").addEventListener("click", () => location.reload())
