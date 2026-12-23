'use client'

import { useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { consoleQualities, type ConsoleQuality } from './console-quality'
import { scalingModes, type ConsoleScalingMode } from './console-session'
import type { ConsoleTraffic } from './console-traffic'

/** What the connection carries at one moment, to see what a preset does. */
export type ConsoleReading = ConsoleTraffic & { width: number; height: number }

const readEveryMs = 1_000

type Rate = { width: number; height: number; updates: number; megabits: number }

const useConsoleRate = (read: () => ConsoleReading | null) => {
  const last = useRef<{ reading: ConsoleReading; at: number } | null>(null)
  const [rate, setRate] = useState<Rate | null>(null)
  useVisibilityAwareInterval({
    immediate: true,
    intervalMs: readEveryMs,
    runOnFocus: false,
    task: () => {
      const reading = read()
      const at = performance.now()
      const before = last.current
      last.current = reading && { reading, at }
      // A connection that started over counts from zero again.
      if (!reading || !before || reading.bytes < before.reading.bytes) {
        setRate(null)
        return
      }
      const seconds = (at - before.at) / 1000
      setRate({
        width: reading.width,
        height: reading.height,
        updates: (reading.updates - before.reading.updates) / seconds,
        megabits: ((reading.bytes - before.reading.bytes) * 8) / 1e6 / seconds
      })
    }
  })
  return rate
}

/** How the picture is sent and shown, and what that costs right now. */
export const ConsoleStreamingPanel = ({
  quality,
  onQuality,
  scaling,
  onScaling,
  resizeDisabled,
  read
}: {
  quality: ConsoleQuality
  onQuality: (quality: ConsoleQuality) => void
  scaling: ConsoleScalingMode
  onScaling: (mode: ConsoleScalingMode) => void
  /** Resize guest is unavailable: no control, or an automation holds the resolution. */
  resizeDisabled: boolean
  read: () => ConsoleReading | null
}) => {
  const t = useTranslations('virtualMachines.console.streaming')
  const tScaling = useTranslations('virtualMachines.console.scaling')
  const format = useFormatter()
  const rate = useConsoleRate(read)

  return (
    <div className='grid gap-4'>
      <FormField
        layout='vertical'
        label={t('preset')}
        description={t(`description.${quality}`)}
      >
        <SegmentedControl
          aria-label={t('preset')}
          value={quality}
          options={consoleQualities.map(value => ({ value, label: t(`presets.${value}`) }))}
          onValueChange={onQuality}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={tScaling('label')}
        description={resizeDisabled ? tScaling('resizeUnavailable') : tScaling(`description.${scaling}`)}
      >
        <SegmentedControl
          aria-label={tScaling('label')}
          value={scaling}
          options={scalingModes.map(value => ({
            value,
            label: tScaling(value),
            disabled: value === 'resize' && resizeDisabled
          }))}
          onValueChange={onScaling}
        />
      </FormField>
      <p
        data-slot='console-rate'
        className='border-t border-surface-border/60 pt-3 text-xs text-foreground-muted tabular-nums'
      >
        {rate
          ? t('rate', {
              size: `${rate.width} × ${rate.height}`,
              updates: format.number(rate.updates, { maximumFractionDigits: 0 }),
              megabits: format.number(rate.megabits, { maximumFractionDigits: rate.megabits < 10 ? 1 : 0 })
            })
          : t('noRate')}
      </p>
    </div>
  )
}
