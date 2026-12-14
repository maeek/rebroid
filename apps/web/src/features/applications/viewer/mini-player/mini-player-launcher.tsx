'use client'

import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { DisplayViewerEmbed } from '@/features/applications/viewer/display/display-viewer-embed'
import { loadViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import { getBff } from '@/lib/http/bff'
import { onMiniPlayerRequest } from '@/shared/model/mini-player-request'
import type { AndroidApplication } from '@/shared/contracts/application'

/** How long a launch waits for the device to run and its display to open. Starting a stopped device takes longest. */
const launchTimeoutMs = 120_000
const pinRetryMs = 300

/**
 * Opens a device's display in the mini player for pages that have no viewer of their own, such as the workflow editor.
 * It mounts the same embedded viewer the device page uses, out of sight, and minimizes it once its display registers;
 * the provider then keeps the player across route changes like any minimized viewer.
 */
export function MiniPlayerLauncher({
  isDesktop,
  pinnedAppId,
  minimize
}: {
  isDesktop: boolean
  pinnedAppId: string | undefined
  minimize: (appId: string) => void
}) {
  const [launch, setLaunch] = useState<{ deviceId: string; until: number } | null>(null)

  useEffect(
    () =>
      onMiniPlayerRequest(deviceId => {
        if (!isDesktop) return false
        setLaunch({ deviceId, until: Date.now() + launchTimeoutMs })
        return true
      }),
    [isDesktop]
  )

  const done = useCallback(() => setLaunch(null), [])
  const pinned = launch !== null && pinnedAppId === launch.deviceId
  // Once pinned the provider owns the player, and the launch is done.
  if (pinned) setLaunch(null)
  if (!launch || pinned) return null
  return (
    <ActiveLaunch
      key={launch.deviceId}
      launch={launch}
      minimize={minimize}
      onDone={done}
    />
  )
}

function ActiveLaunch({
  launch,
  minimize,
  onDone
}: {
  launch: { deviceId: string; until: number }
  minimize: (appId: string) => void
  onDone: () => void
}) {
  const device = useQuery({
    queryKey: ['mini-player-launch', launch.deviceId],
    queryFn: ({ signal }) =>
      getBff<AndroidApplication>(`/api/bff/devices/${encodeURIComponent(launch.deviceId)}`, signal),
    // A run that starts the device first: wait until it is running before opening its display.
    refetchInterval: query => (query.state.data?.status.currentStatus === 'running' ? false : 2000),
    retry: false,
    gcTime: 0
  })
  const app = device.data ? mapAndroidApplicationToAppDefinition(device.data) : null
  const running = app?.status === 'running'

  // Minimizing only takes once the viewer has registered its display, so keep asking until it is pinned.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() > launch.until) onDone()
      else if (running) minimize(launch.deviceId)
    }, pinRetryMs)
    return () => window.clearInterval(timer)
  }, [launch, minimize, onDone, running])

  useEffect(() => {
    if (device.error) onDone()
  }, [device.error, onDone])

  if (!app || !running) return null

  return (
    <div
      aria-hidden
      inert
      className='pointer-events-none fixed top-0 -left-[10000px] h-[640px] w-[480px] overflow-hidden opacity-0'
      style={{ '--app-viewer-height': '640px' } as React.CSSProperties}
    >
      <DisplayViewerEmbed
        key={app.id}
        app={app}
        viewerSettings={loadViewerSettings()}
        canControlViewer
        canCaptureScreenshot={false}
      />
    </div>
  )
}
