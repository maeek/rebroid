'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Hint } from '@/components/ui/hint'
import { chosenSurfaceClassName, controlHoverClassName, controlSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { containersOnHosts } from '@/shared/model/features/host-features'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { withAgentService, type AgentServices } from './agent-services'

const agentServiceIds = ['virtualMachines', 'docker', 'containerWorkspaces'] as const satisfies (keyof AgentServices)[]
const icons = {
  virtualMachines: resourceIcons.virtualMachine,
  docker: resourceIcons.container,
  containerWorkspaces: resourceIcons.workspace
}

/** Whether a new agent can be set up for containers, and whether they have to be turned on in Rebroid first. */
export const useContainersOnHosts = () =>
  containersOnHosts(useFeatureFlags().getFeature('feature.container-workspaces'))

/**
 * What Rebroid manages on a new host, as equal choices. Over SSH that is its virtual machines, and the rest stays in
 * sight with what it needs.
 */
export const AgentServicesField = ({
  value,
  overSsh = false,
  fixed,
  virtualMachinesEnabled = true,
  onChange
}: {
  value: AgentServices
  overSsh?: boolean
  /** A service the host always has here. */
  fixed?: keyof AgentServices
  /** Off, they are no choice, and the agent is there for its Docker. */
  virtualMachinesEnabled?: boolean
  onChange: (value: AgentServices) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog.services')
  const features = useTranslations('virtualMachines.hosts.features')
  const id = useId()
  const containers = useContainersOnHosts()
  const offered = { virtualMachines: virtualMachinesEnabled, docker: true, containerWorkspaces: containers.offered }
  const shown = agentServiceIds.filter(service => offered[service])
  const fixedService = virtualMachinesEnabled ? fixed : 'docker'
  const nothing = !shown.some(service => value[service])
  return (
    <div
      role='group'
      aria-labelledby={id}
      className='grid min-w-0 gap-1.5'
    >
      <p
        id={id}
        className='text-sm font-medium'
      >
        {t('title')}
      </p>
      <div className='grid gap-2.5 sm:grid-cols-2'>
        {shown.map(service => {
          const Icon = icons[service]
          const missing = overSsh && service !== 'virtualMachines'
          const checked = value[service] && !missing
          const locked = overSsh || fixedService === service
          return (
            <label
              key={service}
              htmlFor={`${id}-${service}-box`}
              data-chosen={checked || undefined}
              className={cn(
                controlSurfaceClassName,
                chosenSurfaceClassName,
                'flex min-h-16 min-w-0 items-center gap-3 rounded-control px-3.5 py-3 motion-safe:transition-colors',
                service === 'containerWorkspaces' && 'sm:col-span-2',
                locked ? 'cursor-default' : cn('cursor-pointer', controlHoverClassName)
              )}
            >
              <Icon
                aria-hidden
                className={cn('size-5 shrink-0', checked ? 'text-primary' : 'text-foreground-muted')}
              />
              <span className='grid min-w-0 flex-1 gap-0.5'>
                <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm leading-5 font-medium touch:text-base/6'>
                  <span id={`${id}-${service}`}>{features(service)}</span>
                  {missing ? <Badge variant='neutral'>{features('needsAgent')}</Badge> : null}
                </span>
                <span
                  id={`${id}-${service}-description`}
                  className='text-xs leading-4.5 text-foreground-muted touch:text-sm/5'
                >
                  {t(service)}
                </span>
              </span>
              <Checkbox
                id={`${id}-${service}-box`}
                aria-labelledby={`${id}-${service}`}
                aria-describedby={`${id}-${service}-description`}
                checked={checked}
                disabled={locked}
                onCheckedChange={next => onChange(withAgentService(value, service, next === true))}
              />
            </label>
          )
        })}
      </div>
      <Hint
        live
        tone={nothing ? 'warning' : 'muted'}
      >
        {overSsh || fixedService ? null : <>{t('choose')} </>}
        {nothing ? null : t(overSsh || fixedService ? 'accessOne' : 'access')}
      </Hint>
    </div>
  )
}
