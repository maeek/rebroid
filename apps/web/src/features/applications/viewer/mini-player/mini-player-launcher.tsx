'use client'

import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { DisplayViewerEmbed } from '@/features/applications/viewer/display/display-viewer-embed'
import { loadViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import { getBff } from '@/lib/http/bff'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { onMiniPlayerRequest, type MiniPlayerTarget } from '@/shared/model/mini-player-request'
import { ExternalMiniPlayer } from './external-mini-player'
import type { AndroidApplication } from '@/shared/contracts/application'

/** How long a launch waits for the device to run and its display to open. Starting a stopped device takes longest. */
const launchTimeoutMs = 120_000
const pinRetryMs = 300

type Launch = MiniPlayerTarget & { until: number }

/**
 * Opens a device's display in the mini player for pages that have no viewer of their own, such as the workflow editor,
 * on any screen size. For a managed device it mounts the same embedded viewer the device page uses, out of sight, and
 * pins it once its display registers; the provider then keeps the player across route changes like any minimized
 * viewer. An external device gets its own floating player. Only one player shows at a time.
 */
export function MiniPlayerLauncher({
  pinnedAppId,
  pin,
  closePinned
}: {
  pinnedAppId: string | undefined
  pin: (appId: string) => void
  closePinned: () => void
}) {
  const [launch, setLaunch] = useState<Launch | null>(null)
  const [seenPin, setSeenPin] = useState(pinnedAppId)

  useEffect(
    () =>
      onMiniPlayerRequest(target => {
        if (target.kind === 'external') closePinned()
        setLaunch({ ...target, until: Date.now() + launchTimeoutMs })
        return true
      }),
    [closePinned]
  )

  const done = useCallback(() => setLaunch(null), [])
  // A viewer minimized elsewhere replaces an external player.
  if (pinnedAppId !== seenPin) {
    setSeenPin(pinnedAppId)
    if (pinnedAppId && launch?.kind === 'external') setLaunch(null)
  }
  if (launch?.kind === 'external')
    return (
      <ExternalMiniPlayer
        key={launch.id}
        deviceId={launch.id}
        until={launch.until}
        onClose={done}
      />
    )
  const pinned = launch !== null && pinnedAppId === launch.id
  // Once pinned the provider owns the player, and the launch is done.
  if (pinned) setLaunch(null)
  if (!launch || pinned) return null
  return (
    <ActiveLaunch
      key={launch.id}
      launch={launch}
      pin={pin}
      onDone={done}
    />
  )
}

function ActiveLaunch({ launch, pin, onDone }: { launch: Launch; pin: (appId: string) => void; onDone: () => void }) {
  const device = useQuery({
    queryKey: ['mini-player-launch', launch.id],
    queryFn: ({ signal }) => getBff<AndroidApplication>(`/api/bff/devices/${encodeURIComponent(launch.id)}`, signal),
    // A run that starts the device first: wait until it is running before opening its display.
    enabled: query => query.state.data?.status.currentStatus !== 'running',
    ...useLiveQueryOptions(['devices'], 2_000),
    retry: false,
    gcTime: 0
  })
  const app = device.data ? mapAndroidApplicationToAppDefinition(device.data) : null
  const running = app?.status === 'running'

  // Pinning only takes once the viewer has registered its display, so keep asking until it is pinned.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() > launch.until) onDone()
      else if (running) pin(launch.id)
    }, pinRetryMs)
    return () => window.clearInterval(timer)
  }, [launch, pin, onDone, running])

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
