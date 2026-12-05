'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { getBff } from '@/lib/http/bff'
import type { SchedulePreview } from '@/shared/contracts/scheduled-task'

export function SchedulePreviewDescription({ expression, enabled }: { expression: string; enabled: boolean }) {
  const [result, setResult] = useState<{ expression: string; preview?: SchedulePreview }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const preview = await getBff<SchedulePreview>(
          `/api/bff/schedules/preview?${new URLSearchParams({ cronExpression: expression })}`,
          controller.signal
        )
        if (!controller.signal.aborted) setResult({ expression, preview })
      } catch {
        if (!controller.signal.aborted) setResult({ expression })
      }
    }
    const timer = window.setTimeout(() => void load(), 200)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [expression, attempt])

  const current = result?.expression === expression ? result : undefined
  let description
  if (!current) {
    description = 'Checking the scheduler time zone and next run…'
  } else if (!current.preview) {
    description = (
      <>
        Schedule preview unavailable.{' '}
        <Button
          variant='link'
          type='button'
          onClick={() => {
            setResult(undefined)
            setAttempt(value => value + 1)
          }}
        >
          Retry preview
        </Button>
      </>
    )
  } else {
    const { nextRunAt, timeZone } = current.preview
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
