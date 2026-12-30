'use client'

import { useMemo } from 'react'
import { storeChoice, useStoredChoice } from '@/hooks/use-stored-choice'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'

const storageKeyPrefix = 'rebroid.viewer-display-size.'
const sizes = ['original', 'window'] as const

/** How a viewer sizes one display. Undefined for a display that keeps its own size. */
export type DisplayFit = {
  enabled: boolean
  /** A workflow run keeps the device at its own size for now. */
  held: boolean
  onToggle: () => void
}

/**
 * Whether displays are fitted to this window. The size of the device itself
 * never changes: this browser remembers the choice for each device, and the
 * display goes back to its own size when nobody fits it any more.
 */
export const useDisplayFit = (
  applicationId: string,
  surfaces: DisplayViewerSurface[],
  canControl: boolean
): ReadonlyMap<string, DisplayFit> => {
  const storageKey = storageKeyPrefix + applicationId
  const [size] = useStoredChoice(storageKey, sizes, 'original')
  const inRun = Boolean(useBusyMachine({ kind: 'managed', id: applicationId }))
  return useMemo(() => {
    const onToggle = () => storeChoice(storageKey, size === 'window' ? 'original' : 'window')
    return new Map(
      surfaces
        .filter(surface => canControl && surface.resizable)
        .map(surface => {
          // A run acts on the main display only.
          const held = inRun && surface.kind === 'main'
          return [surface.id, { enabled: size === 'window' && !held, held, onToggle }]
        })
    )
  }, [canControl, inRun, size, storageKey, surfaces])
}
