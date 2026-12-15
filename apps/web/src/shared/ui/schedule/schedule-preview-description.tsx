'use client'

import { useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { getBff } from '@/lib/http/bff'
import type { SchedulePreview } from '@/shared/contracts/scheduled-task'

const previewDebounceMs = 200

const waitForTyping = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, previewDebounceMs)
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer)
      reject(new DOMException('The schedule changed.', 'AbortError'))
    })
  })

export function SchedulePreviewDescription({ expression, enabled }: { expression: string; enabled: boolean }) {
  const t = useTranslations('sharedUi.schedule.preview')
  const format = useFormatter()
  const query = useQuery({
    queryKey: ['schedule-preview', expression],
    queryFn: async ({ signal }) => {
      // The key changes on every keystroke; an abandoned key aborts its wait before any request is sent.
      await waitForTyping(signal)
      return getBff<SchedulePreview>(
        `/api/bff/schedules/preview?${new URLSearchParams({ cronExpression: expression })}`,
        signal
      )
    },
    refetchOnWindowFocus: false,
    retry: false
  })
  const preview = query.data
  let description
  if (!preview && (!query.isError || query.isFetching)) {
    description = t('checking')
  } else if (!preview) {
    description = (
      <>
        {t('unavailable')}{' '}
        <Button
          variant='link'
          type='button'
          onClick={() => void query.refetch()}
        >
          {t('retry')}
        </Button>
      </>
    )
  } else {
    const { nextRunAt, timeZone } = preview
    const localTime = format.dateTime(new Date(nextRunAt), {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short'
    })
    description = (
      <>
        <p>{t('timeZone', { timeZone })}</p>
        <p>
          {t.rich(enabled ? 'nextRun' : 'nextRunIfEnabled', {
            time: () => <time dateTime={nextRunAt}>{localTime}</time>
          })}
        </p>
      </>
    )
  }
  return (
    <div
      aria-live='polite'
      className='text-sm text-foreground-muted'
    >
      {description}
    </div>
  )
}
