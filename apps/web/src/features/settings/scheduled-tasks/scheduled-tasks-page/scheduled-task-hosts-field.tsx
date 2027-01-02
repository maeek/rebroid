'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { HostName } from '@/shared/ui/host-name'
import type { TaskHosts } from './schedule-utils'
import type { HostChoice } from '@/shared/ui/host-field'

/** Chooses the agents that a Docker task works on. One that was chosen and is gone stays listed until it is left out. */
export const ScheduledTaskHostsField = ({
  hosts,
  value,
  modified,
  onChange
}: {
  hosts: readonly HostChoice[]
  value: TaskHosts
  modified: boolean
  onChange: (hosts: TaskHosts) => void
}) => {
  const t = useTranslations('settingsScheduledTasks.form.hosts')
  const tHosts = useTranslations('platform.hosts')
  const id = useId()
  const isAll = value === 'all'
  const chosen = new Set(isAll ? [] : value)
  const gone = [...chosen].filter(hostId => !hosts.some(host => host.id === hostId))
  const choices: HostChoice[] = [
    ...hosts,
    ...gone.map(hostId => ({ id: hostId, name: t(isLocalDockerHost(hostId) ? 'noEngine' : 'gone') }))
  ]

  return (
    <div className='grid gap-3'>
      <FormField
        layout='vertical'
        label={t('label')}
        description={isAll ? t('allDescription') : t('chosenDescription')}
        error={!isAll && chosen.size === 0 ? t('none') : undefined}
        modified={modified}
      >
        <SegmentedControl
          aria-label={t('label')}
          value={isAll ? 'all' : 'chosen'}
          options={[
            { value: 'all', label: t('all') },
            { value: 'chosen', label: t('chosen') }
          ]}
          onValueChange={next => onChange(next === 'all' ? 'all' : hosts.map(host => host.id))}
        />
      </FormField>
      {isAll ? null : (
        <ul
          aria-label={t('chosen')}
          className='scrollbar-thin grid max-h-60 gap-1 overflow-y-auto'
        >
          {choices.map(({ id: hostId, name, connected }) => (
            <li
              key={hostId}
              className='flex min-h-9 min-w-0 items-center gap-3 px-1 text-sm touch:min-h-11'
            >
              <Checkbox
                id={`${id}-${hostId}`}
                aria-labelledby={`${id}-${hostId}-label`}
                checked={chosen.has(hostId)}
                onCheckedChange={checked =>
                  onChange(
                    choices
                      .map(choice => choice.id)
                      .filter(choiceId => (choiceId === hostId ? checked : chosen.has(choiceId)))
                  )
                }
              />
              <label
                id={`${id}-${hostId}-label`}
                htmlFor={`${id}-${hostId}`}
                className='flex min-w-0 flex-1 items-center gap-2'
              >
                <HostName
                  hostId={hostId}
                  name={name}
                />
                {connected === false ? <span className='text-foreground-muted'>{tHosts('away')}</span> : null}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
