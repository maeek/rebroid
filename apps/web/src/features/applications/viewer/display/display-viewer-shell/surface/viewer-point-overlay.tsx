'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import {
  cancelViewerPointPick,
  completeViewerPointPick,
  getViewerPointHint,
  subscribeViewerPointHint
} from '@/shared/model/viewer-point-hint'

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Where a step tried from the Workflows tab will act on this device's screen. While a point is being picked, the next
 * click on the screen chooses it instead of reaching the device; Escape cancels.
 */
export const ViewerPointOverlay = ({ deviceId }: { deviceId: string }) => {
  const t = useTranslations('viewer.surface')
  const hint = useSyncExternalStore(subscribeViewerPointHint, getViewerPointHint, () => null)
  const shown = hint?.deviceId === deviceId ? hint : null
  const picking = Boolean(shown?.picking)

  useEffect(() => {
    if (!picking) return
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelViewerPointPick()
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [picking])

  if (!shown?.point && !picking) return null
  return (
    <div
      data-slot='viewer-point-overlay'
      className={cn(
        'absolute inset-0 z-[2]',
        picking ? 'cursor-crosshair bg-black/15 ring-2 ring-primary ring-inset' : 'pointer-events-none'
      )}
      onPointerDown={
        picking
          ? event => {
              event.preventDefault()
              event.stopPropagation()
              const rect = event.currentTarget.getBoundingClientRect()
              completeViewerPointPick(deviceId, {
                x: Number(clamp((event.clientX - rect.left) / rect.width).toFixed(4)),
                y: Number(clamp((event.clientY - rect.top) / rect.height).toFixed(4))
              })
            }
          : undefined
      }
    >
      {picking ? (
        <span className='absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-surface-floating-control px-3 py-1 text-xs font-medium text-foreground shadow-control'>
          {t('pickHint')}
        </span>
      ) : null}
      {shown?.point ? (
        <span
          aria-hidden
          className='absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary shadow-[0_0_0_2px_rgb(0_0_0/0.45)] before:absolute before:top-1/2 before:left-1/2 before:size-1.5 before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:bg-primary'
          style={{ left: `${shown.point.x * 100}%`, top: `${shown.point.y * 100}%` }}
        />
      ) : null}
    </div>
  )
}
