import type { RecentApp } from '@/shared/contracts/recent-app'

export const navigationAppsLimit = 5

export const recentAppsUpdatedEvent = 'rebroid-recent-apps-updated'

export const notifyRecentAppsUpdated = (apps?: RecentApp[]): void => {
  window.dispatchEvent(new CustomEvent(recentAppsUpdatedEvent, { detail: apps }))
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
