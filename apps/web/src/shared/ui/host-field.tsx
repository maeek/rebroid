'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useHostCount } from '@/shared/model/hosts/host-colors-context'
import { HostName } from './host-name'

type HostChoice = {
  id: string
  name: string
  /** False while the agent does not answer: it is shown, but nothing new can go to it. */
  connected?: boolean
}

/**
 * Chooses the agent that something is created on. Every form that creates something on an agent uses it. Without agents
 * there is nothing to choose or to say, so it is not there; with them it is, also while only one of them can be chosen.
 */
export const HostField = ({
  hosts,
  hostId,
  description,
  onHostChange
}: {
  hosts: readonly HostChoice[]
  hostId: string | null | undefined
  description?: string
  onHostChange: (hostId: string) => void
}) => {
  const t = useTranslations('platform.hosts')
  const severalHosts = useHostCount() > 1 || hosts.length > 1
  const chosen = hosts.find(({ id }) => id === hostId)
  if (!severalHosts || !chosen) return null
  return (
    <FormField
      layout='vertical'
      label={t('column')}
      description={description}
    >
      <Select
        value={chosen.id}
        onValueChange={onHostChange}
      >
        <SelectTrigger
          aria-label={t('column')}
          className='w-full'
        >
          <SelectValue>
            <HostName
              hostId={chosen.id}
              name={chosen.name}
            />
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {hosts.map(({ id, name, connected = true }) => (
            <SelectItem
              key={id}
              value={id}
              label={name}
              disabled={!connected}
            >
              <span className='flex min-w-0 items-center gap-2'>
                <HostName
                  hostId={id}
                  name={name}
                />
                {connected ? null : <span className='text-foreground-muted'>{t('away')}</span>}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}
