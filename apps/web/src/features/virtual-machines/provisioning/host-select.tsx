'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { HostName } from '@/shared/ui/host-name'
import type { NewMachineHost } from './use-machine-host'

/** Where a new machine runs. */
export const HostSelect = ({
  hosts,
  hostId,
  onHostChange
}: {
  hosts: readonly NewMachineHost[]
  hostId: string
  onHostChange: (hostId: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  return (
    <FormField
      layout='vertical'
      label={t('host')}
      description={t('hostDescription')}
    >
      <Select
        value={hostId}
        onValueChange={value => onHostChange(String(value))}
      >
        <SelectTrigger
          aria-label={t('host')}
          className='w-full'
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {hosts.map(host => (
            <SelectItem
              key={host.id}
              value={host.id}
              disabled={!host.connected}
            >
              <HostName
                hostId={host.id}
                name={host.name}
              />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}
