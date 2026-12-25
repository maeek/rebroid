'use client'

import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ConsoleChoice } from '@/shared/ui/console-player/console-preferences'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'

export const linkChoice = ({ id }: Pick<MachineConnection, 'id'>): ConsoleChoice => `link:${id}`

/** Beyond this many, the names people gave no longer fit in the toolbar. */
const maxSegments = 3

/** The choice between the machine's own console, RDP and the connections linked to it, for the console's toolbar. */
export const ConsoleSwitcher = ({
  value,
  offersRemoteDesktop,
  connections,
  onValueChange
}: {
  value: ConsoleChoice
  offersRemoteDesktop: boolean
  connections: readonly MachineConnection[]
  onValueChange: (choice: ConsoleChoice) => void
}) => {
  const t = useTranslations('virtualMachines.console.remote')
  const options: { value: ConsoleChoice; label: string }[] = [
    { value: 'vnc', label: t('console') },
    ...(offersRemoteDesktop ? [{ value: 'rdp' as const, label: t('rdp') }] : []),
    ...connections.map(connection => ({ value: linkChoice(connection), label: connection.name }))
  ]
  if (options.length > maxSegments) {
    return (
      <Select
        value={value}
        onValueChange={next => {
          const chosen = options.find(option => option.value === next)
          if (chosen) onValueChange(chosen.value)
        }}
      >
        <SelectTrigger
          size='sm'
          aria-label={t('choose')}
          className='max-w-48'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align='start'>
          {options.map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
  return (
    <SegmentedControl
      size='sm'
      aria-label={t('choose')}
      value={value}
      options={options.map(option => ({
        value: option.value,
        label: (
          <span
            className='max-w-32 truncate'
            title={option.label}
          >
            {option.label}
          </span>
        )
      }))}
      onValueChange={onValueChange}
    />
  )
}
