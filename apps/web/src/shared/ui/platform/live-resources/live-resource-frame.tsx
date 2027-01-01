'use client'

import { type ReactNode } from 'react'
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { StatusDot } from '@/components/ui/status-dot'
import { Visible } from '@/components/ui/visible'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { liveWindowMs } from './live-history'
import { liveStatsSampleIntervalMs } from './live-stats-history'

const sampleSeconds = liveStatsSampleIntervalMs / 1000
const windowMinutes = liveWindowMs / 60_000

/** The section around live graphs: whether they are live or paused, the buttons for that, and why a reading failed. */
export const LiveResourceFrame = ({
  title,
  paused,
  onPausedChange,
  canClear,
  onClear,
  switcher,
  unavailable,
  failure,
  children
}: {
  title: ReactNode
  paused: boolean
  onPausedChange: (paused: boolean) => void
  canClear: boolean
  onClear: () => void
  /** Goes before the buttons. */
  switcher?: ReactNode
  /** Why there is nothing to graph. It takes the place of the live state and its buttons. */
  unavailable?: string | null
  failure: string | null
  children: ReactNode
}) => {
  const t = useTranslations('sharedUi.liveResources')
  const PauseIcon = paused ? IconPlayerPlayFilled : IconPlayerPauseFilled

  return (
    <PlatformResourceSection
      surface='plain'
      title={title}
      headingSpacing='compact'
      description={
        unavailable ? undefined : (
          <span className='inline-flex items-center gap-2'>
            <StatusDot
              tone={paused ? 'neutral' : 'success'}
              pulse={!paused}
            />
            {paused ? t('paused') : t('live', { minutes: windowMinutes, seconds: sampleSeconds })}
          </span>
        )
      }
      actions={
        unavailable ? (
          switcher
        ) : (
          <>
            {switcher}
            <Button
              type='button'
              variant='secondary'
              size='sm'
              aria-pressed={paused}
              onClick={() => onPausedChange(!paused)}
            >
              <PauseIcon
                aria-hidden
                className='size-4'
              />
              {paused ? t('resume') : t('pause')}
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={!canClear}
              onClick={onClear}
            >
              <IconTrash
                aria-hidden
                className='size-4'
              />
              {t('clear')}
            </Button>
          </>
        )
      }
      contentClassName='gap-3'
    >
      <Visible when={unavailable}>
        <Notice
          tone='info'
          title={unavailable}
        />
      </Visible>
      <Visible when={failure}>
        <Notice
          tone='danger'
          title={failure}
        />
      </Visible>
      {children}
    </PlatformResourceSection>
  )
}
