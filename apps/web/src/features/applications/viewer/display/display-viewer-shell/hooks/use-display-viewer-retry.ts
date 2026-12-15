'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'

const retryTimeoutMs = 30_000

export const useDisplayViewerRetry = ({
  surfaces,
  surfaceRefreshVersion,
  refreshSurfaces,
  clearStatus
}: {
  surfaces: DisplayViewerSurface[]
  surfaceRefreshVersion?: number
  refreshSurfaces: () => void
  clearStatus: (surfaceId: string) => void
}) => {
  const t = useTranslations('viewer.surface')
  const refreshVersion = surfaceRefreshVersion ?? surfaces
  const pendingRef = useRef<{ surfaceId: string; refreshVersion: number | DisplayViewerSurface[] } | null>(null)
  const [retryingSurfaceId, setRetryingSurfaceId] = useState<string | null>(null)
  const [retryError, setRetryError] = useState<{ surfaceId: string; message: string } | null>(null)
  const [frameGenerations, setFrameGenerations] = useState<Record<string, number>>({})

  useEffect(() => {
    const pending = pendingRef.current
    if (!pending || pending.refreshVersion === refreshVersion) return
    pendingRef.current = null
    setRetryingSurfaceId(null)
    if (!surfaces.some(surface => surface.id === pending.surfaceId)) return
    clearStatus(pending.surfaceId)
    // A renewed grant may retain its session ID. Replace the terminal browser consumer anyway.
    setFrameGenerations(current => ({ ...current, [pending.surfaceId]: (current[pending.surfaceId] ?? 0) + 1 }))
  }, [surfaces, refreshVersion, clearStatus])

  useEffect(() => {
    if (!retryingSurfaceId) return
    const timer = window.setTimeout(() => {
      pendingRef.current = null
      setRetryingSurfaceId(null)
      setRetryError({
        surfaceId: retryingSurfaceId,
        message: t('reopenFailed')
      })
    }, retryTimeoutMs)
    return () => window.clearTimeout(timer)
  }, [retryingSurfaceId, t])

  const retrySurface = (surfaceId: string) => {
    if (pendingRef.current || !surfaces.some(surface => surface.id === surfaceId)) return
    pendingRef.current = { surfaceId, refreshVersion }
    setRetryError(null)
    setRetryingSurfaceId(surfaceId)
    try {
      refreshSurfaces()
    } catch {
      pendingRef.current = null
      setRetryingSurfaceId(null)
      setRetryError({
        surfaceId,
        message: t('reopenFailed')
      })
    }
  }

  return { frameGenerations, retryingSurfaceId, retryError, retrySurface }
}
