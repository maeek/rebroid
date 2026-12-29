export const navigationAppsLimit = 5
/** The polling query that holds the machines of the sidebar (`RecentApp[]`). */
export const recentAppsQueryName = 'navigation:recent-apps'

const channelName = 'rebroid-recent-apps'
const listeners = new Set<() => void>()
/** Open while this tab listens. Only the web service knows which devices were opened, so the live stream is silent. */
let channel: BroadcastChannel | null = null

const callListeners = () => {
  for (const listener of listeners) listener()
}

/** Has this tab and the browser's other tabs read the recently opened devices again. */
export const notifyRecentAppsUpdated = () => {
  callListeners()
  const sender = channel ?? new BroadcastChannel(channelName)
  sender.postMessage(null)
  if (sender !== channel) sender.close()
}

/** Calls `listener` after each `notifyRecentAppsUpdated` in any tab. Returns what removes it. */
export const onRecentAppsUpdated = (listener: () => void) => {
  if (!channel) {
    channel = new BroadcastChannel(channelName)
    channel.onmessage = callListeners
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    channel?.close()
    channel = null
  }
}

const rememberAgainAfterMs = 60_000
let lastRemembered: { appId: string; at: number } | null = null

/**
 * Remembers a visit in the background and tells the navigation to reload its list. It uses a plain request, so a
 * navigation started while it runs is not held behind it as it would be behind a Server Action.
 */
export const rememberRecentApp = (appId: string): void => {
  const now = Date.now()
  // A machine's tabs are separate pages; one visit is one entry, not one request per tab.
  if (lastRemembered?.appId === appId && now - lastRemembered.at < rememberAgainAfterMs) return
  lastRemembered = { appId, at: now }
  void fetch('/api/bff/shell/recent-devices', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appId }),
    keepalive: true
  })
    .then(response => {
      if (response.ok) notifyRecentAppsUpdated()
    })
    .catch(() => undefined)
}
