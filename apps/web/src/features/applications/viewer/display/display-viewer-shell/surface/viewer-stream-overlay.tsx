'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ViewerPlaceholderWords } from '@/features/applications/viewer/player/viewer-placeholder-screen'
import { cn } from '@/lib/utils'
import { holdFramePicture, type HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import { ScreenStage } from '@/shared/ui/screen-stage/screen-stage'
import { StateViewActionButton, type StateViewAction } from '@/shared/ui/state-view'
import type { ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

/**
 * Covers a device's display while its stream is down, over the last picture the display's frame still holds, and opens
 * onto the display once the stream is back.
 */
export const ViewerStreamOverlay = ({
  status,
  retryError,
  retryAction
}: {
  status?: ViewerStreamStatus
  retryError?: string | null
  retryAction: StateViewAction
}) => {
  const t = useTranslations('viewer.surface.overlay')
  const box = useRef<HTMLDivElement>(null)
  const [picture, setPicture] = useState<HeldPicture | null>(null)
  const blocking = Boolean(status?.blocking)
  const reconnecting = status?.code === 'reconnecting'

  useLayoutEffect(() => {
    const element = box.current
    if (!blocking || !element) return
    // Before the first paint of the cover, so the display never goes dark in between.
    const hold = () => setPicture(holdFramePicture(element.parentElement?.querySelector('iframe'), element))
    hold()
  }, [blocking])

  let mood: 'live' | 'tuning' | 'lost' = 'live'
  if (blocking) mood = reconnecting ? 'tuning' : 'lost'
  return (
    <div
      ref={box}
      className={cn('absolute inset-0', !blocking && 'pointer-events-none')}
    >
      <ScreenStage
        mood={mood}
        state={reconnecting ? 'reconnecting' : 'paused'}
        // An expired session may have lost its access, so nothing of the display stays.
        picture={status?.code === 'session-expired' ? null : picture}
        onOpened={() => setPicture(null)}
      >
        <div
          role={reconnecting ? 'status' : 'alert'}
          className='mx-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 py-4 text-center'
        >
          <ViewerPlaceholderWords
            title={reconnecting ? t('reconnecting') : t('paused')}
            description={reconnecting ? t('willResume') : t('interrupted')}
          />
          {reconnecting ? null : (
            <>
              {retryError ? <p className='text-sm text-foreground-muted'>{retryError}</p> : null}
              <StateViewActionButton action={retryAction} />
            </>
          )}
        </div>
      </ScreenStage>
    </div>
  )
}
