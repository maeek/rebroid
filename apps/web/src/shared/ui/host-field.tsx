'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useHostCount } from '@/shared/model/hosts/host-colors-context'
import { HostName } from './host-name'

export type HostChoice = {
  id: string
  name: string
  /** False while the agent does not answer: it is shown, but nothing new can go to it. */
  connected?: boolean
  /** Why nothing can go to it, when it is something else than that. */
  unavailable?: string | undefined
}

type HostSelectProps = {
  hosts: readonly HostChoice[]
  chosen: HostChoice
  onHostChange: (hostId: string) => void
  className: string
  disabled?: boolean
  /** Given by the field around it. */
  id?: string
}

/** The control of `HostField` alone, for a place that has a field of its own around it. */
export const HostSelect = ({ hosts, chosen, onHostChange, className, disabled = false, id }: HostSelectProps) => {
  const t = useTranslations('platform.hosts')
  return (
    <Select
      id={id}
      value={chosen.id}
      disabled={disabled}
      onValueChange={onHostChange}
    >
      <SelectTrigger
        aria-label={t('column')}
        className={className}
      >
        <SelectValue>
          <HostName
            hostId={chosen.id}
            name={chosen.name}
          />
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {hosts.map(({ id: hostId, name, connected = true, unavailable }) => (
          <SelectItem
            key={hostId}
            value={hostId}
            label={name}
            disabled={!connected}
          >
            <span className='flex min-w-0 items-center gap-2'>
              <HostName
                hostId={hostId}
                name={name}
              />
              {connected ? null : <span className='text-foreground-muted'>{unavailable ?? t('away')}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Whether there is an agent to choose or to name at all. */
export const useSeveralHosts = (hosts: readonly HostChoice[]) => useHostCount() > 1 || hosts.length > 1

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
  const severalHosts = useSeveralHosts(hosts)
  const chosen = hosts.find(({ id }) => id === hostId)
  if (!severalHosts || !chosen) return null
  return (
    <FormField
      layout='vertical'
      label={t('column')}
      description={description}
    >
      <HostSelect
        hosts={hosts}
        chosen={chosen}
        className='w-full'
        onHostChange={onHostChange}
      />
    </FormField>
  )
}
