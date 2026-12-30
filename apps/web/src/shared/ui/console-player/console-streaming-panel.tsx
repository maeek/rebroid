'use client'

import { useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceList } from './choice-list'
import { ConnectionReadings } from './connection-readings'
import { PanelSection } from './console-panel'
import { consoleQualities, type ConsoleQuality } from './console-quality'
import { ConsoleScalingField } from './console-scaling-field'
import type { ConsoleScalingMode } from './console-session'
import type { ConsoleTraffic } from './console-traffic'

/** What the connection carried until now, and the size of the picture. */
export type ConsoleReading = ConsoleTraffic & { width: number; height: number }

type Rate = { updates: number; megabits: number; delayMs: number | null }

/** What came in between two readings. Null at the first one, and after a connection that counts from zero again. */
const useConsoleRate = (read: () => ConsoleReading | null) => {
  const last = useRef<{ reading: ConsoleReading; at: number } | null>(null)
  return (): Rate | null => {
    const reading = read()
    const at = performance.now()
    const before = last.current
    last.current = reading && { reading, at }
    if (!reading || !before || reading.bytes < before.reading.bytes || at <= before.at) return null
    const seconds = (at - before.at) / 1000
    return {
      updates: (reading.updates - before.reading.updates) / seconds,
      megabits: ((reading.bytes - before.reading.bytes) * 8) / 1e6 / seconds,
      delayMs: reading.delayMs
    }
  }
}

/** How the picture is sent and shown, and what that costs right now. */
export const ConsoleStreamingPanel = ({
  quality,
  onQuality,
  scaling,
  onScaling,
  resizeDisabled,
  note,
  read
}: {
  quality: ConsoleQuality
  onQuality: (quality: ConsoleQuality) => void
  scaling: ConsoleScalingMode
  onScaling: (mode: ConsoleScalingMode) => void
  /** Resize guest is unavailable: no control, or an automation holds the resolution. */
  resizeDisabled: boolean
  /** What the way to this machine does to the picture. */
  note?: ReactNode
  read: () => ConsoleReading | null
}) => {
  const t = useTranslations('virtualMachines.console.streaming')
  const readRate = useConsoleRate(read)

  return (
    <div className='grid gap-6'>
      <PanelSection title={t('connection')}>
        <ConnectionReadings
          read={() => {
            const rate = readRate()
            return [
              { id: 'updates', label: t('updates'), unit: t('updatesUnit'), value: rate?.updates ?? null },
              {
                id: 'megabits',
                label: t('received'),
                unit: t('receivedUnit'),
                value: rate?.megabits ?? null,
                digits: rate && rate.megabits >= 10 ? 0 : 1
              },
              { id: 'delay', label: t('delay'), unit: t('delayUnit'), value: rate?.delayMs ?? null }
            ]
          }}
        />
        {note ? <p className='text-xs text-foreground-muted'>{note}</p> : null}
      </PanelSection>
      <PanelSection title={t('preset')}>
        <ChoiceList
          label={t('preset')}
          value={quality}
          options={consoleQualities.map(value => ({
            value,
            label: t(`presets.${value}`),
            description: t(`description.${value}`)
          }))}
          onValueChange={onQuality}
        />
      </PanelSection>
      <ConsoleScalingField
        scaling={scaling}
        onScaling={onScaling}
        resizeDisabled={resizeDisabled}
      />
    </div>
  )
}
