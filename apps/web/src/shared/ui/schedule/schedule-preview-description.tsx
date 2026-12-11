'use client'

import { useQuery } from '@tanstack/react-query'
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
    description = 'Checking the scheduler time zone and next run…'
  } else if (!preview) {
    description = (
      <>
        Schedule preview unavailable.{' '}
        <Button
          variant='link'
          type='button'
          onClick={() => void query.refetch()}
        >
          Retry preview
        </Button>
      </>
    )
  } else {
    const { nextRunAt, timeZone } = preview
    const localTime = new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short'
    }).format(new Date(nextRunAt))
    description = (
      <>
        <p>Schedule time zone: {timeZone}</p>
        <p>
          {enabled ? 'Next scheduled time in your time zone' : 'If enabled, the next run in your time zone would be'}:{' '}
          <time dateTime={nextRunAt}>{localTime}</time>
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
