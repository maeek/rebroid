'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { OverviewFacts, OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { summarizePorts } from './container-detail-utils'
import { ContainerHealthSection } from './container-health-section'
import { useUptime } from './use-uptime'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'
import type { ContainerInspect } from '@/shared/model/platform/docker-inspect'
import type { DetailField } from '@/shared/ui/detail-fields'

type Container = PlatformContainerDetails['container']

/** How many ports the overview names before it refers to the Networks tab. */
const portsShown = 3

const Lines = ({ main, detail, code }: { main: ReactNode; detail: ReactNode; code?: boolean }) => (
  <span className='grid'>
    <span className={code ? 'font-mono' : undefined}>{main}</span>
    {detail ? <span className='text-xs text-foreground-muted touch:text-sm/5'>{detail}</span> : null}
  </span>
)

/** Since when the container runs, or how and when it ended. */
const useRunFields = (container: Container, inspect: ContainerInspect): DetailField[] => {
  const t = useTranslations('platformDetails.container.overview')
  const formatters = useFormatters()
  const uptime = useUptime(inspect.startedAt, isContainerRunning(container))
  if (container.state === 'created') return [{ label: t('created'), value: formatters.dateTime(container.createdAt) }]
  if (container.state === 'exited' || container.state === 'dead')
    return [
      { label: t('finished'), value: formatters.dateTime(inspect.finishedAt) },
      {
        label: t('exitCode'),
        value: (
          <Lines
            main={inspect.exitCode ?? '—'}
            detail={inspect.outOfMemory ? t('outOfMemory') : null}
          />
        )
      }
    ]
  if (!isContainerRunning(container)) return [{ label: t('started'), value: formatters.dateTime(inspect.startedAt) }]
  return [
    {
      label: t('uptime'),
      value: (
        <Lines
          main={uptime ?? '—'}
          detail={inspect.startedAt ? t('since', { time: formatters.dateTime(inspect.startedAt) }) : null}
        />
      )
    }
  ]
}

const ContainerImage = ({ hostId, details }: { hostId: string; details: PlatformContainerDetails }) => {
  const t = useTranslations('platformDetails.container.overview')
  const { container, relatedImage } = details
  if (!relatedImage)
    return (
      <Lines
        main={container.image}
        detail={t('imageMissing')}
      />
    )
  return (
    <ResourceLink
      className='whitespace-normal break-words'
      href={imageHref({ hostId, id: relatedImage.id })}
    >
      {container.image}
    </ResourceLink>
  )
}

const ContainerPorts = ({ container }: { container: Container }) => {
  const t = useTranslations('platformDetails.container.overview')
  const { published, exposed } = summarizePorts(container.ports)
  const ports = published.length ? published : exposed
  if (!ports.length) return t('noPorts')
  const more = ports.length - portsShown
  return (
    <Lines
      code
      main={ports.slice(0, portsShown).map(port => (
        <span
          key={port}
          className='block'
        >
          {port}
        </span>
      ))}
      detail={
        [published.length ? null : t('notPublished'), more > 0 ? t('more', { count: more }) : null]
          .filter(Boolean)
          .join(' · ') || null
      }
    />
  )
}

const useRestartPolicy = ({ restartPolicy, restartCount }: ContainerInspect) => {
  const t = useTranslations('platformDetails.container.overview')
  const policyText = () => {
    if (!restartPolicy || restartPolicy.name === 'no') return t('restartPolicy.no')
    if (!restartPolicy.maximumRetries) return restartPolicy.name
    return t('restartPolicy.withRetries', { name: restartPolicy.name, count: restartPolicy.maximumRetries })
  }
  return (
    <Lines
      main={policyText()}
      detail={restartCount ? t('restartPolicy.restarts', { count: restartCount }) : null}
    />
  )
}

const useAddress = (container: Container, inspect: ContainerInspect) => {
  const t = useTranslations('platformDetails.container.overview')
  if (inspect.networkMode === 'host') return { value: t('hostAddress') }
  const addresses = inspect.endpoints.flatMap(endpoint => endpoint.ipAddress ?? endpoint.ipv6Address ?? [])
  // The prefix belongs to the network, and what people copy is the address.
  const address = addresses[0]?.split('/')[0]
  if (!address) return { value: isContainerRunning(container) ? t('noAddress') : t('addressWhenRunning') }
  return {
    value: (
      <Lines
        code
        main={address}
        detail={addresses.length > 1 ? t('more', { count: addresses.length - 1 }) : null}
      />
    ),
    copyValue: address
  }
}

const useOverviewFields = (
  hostId: string,
  details: PlatformContainerDetails,
  inspect: ContainerInspect
): DetailField[] => {
  const t = useTranslations('platformDetails.container.overview')
  const formatters = useFormatters()
  const runFields = useRunFields(details.container, inspect)
  const restartPolicy = useRestartPolicy(inspect)
  const address = useAddress(details.container, inspect)
  const { container } = details
  const sectionHref = (section: 'networks' | 'storage') => containerResourceHref({ hostId, id: container.id }, section)
  const limits = [
    inspect.cpuLimit ? t('cpuLimit', { cpus: formatters.number(inspect.cpuLimit) }) : null,
    inspect.memoryLimitBytes ? t('memoryLimit', { memory: formatters.memorySize(inspect.memoryLimitBytes) }) : null
  ].filter(Boolean)

  return [
    {
      label: t('image'),
      value: (
        <ContainerImage
          hostId={hostId}
          details={details}
        />
      ),
      copyValue: container.image
    },
    ...runFields,
    ...(container.applicationId
      ? [
          {
            label: t('machine'),
            value: (
              <ResourceLink href={resourceMachineHref(container.labels, container.applicationId)}>
                {container.applicationName || container.applicationId}
              </ResourceLink>
            )
          }
        ]
      : []),
    { label: t('address'), ...address },
    { label: t('ports'), value: <ContainerPorts container={container} /> },
    { label: t('restartPolicy.label'), value: restartPolicy },
    { label: t('limits'), value: limits.join(' · ') || t('noLimits') },
    {
      label: t('networks'),
      value: (
        <ResourceLink href={sectionHref('networks')}>
          {t('networkCount', { count: inspect.endpoints.length || container.networks.length })}
        </ResourceLink>
      )
    },
    {
      label: t('storage'),
      value: (
        <ResourceLink href={sectionHref('storage')}>{t('mountCount', { count: inspect.mounts.length })}</ResourceLink>
      )
    },
    ...(inspect.error ? [{ label: t('lastError'), value: inspect.error, fullWidth: true }] : [])
  ]
}

/** The facts people look up most, and the container's health. Everything else has a tab. */
export const ContainerOverviewContent = ({
  hostId,
  details,
  inspect
}: {
  hostId: string
  details: PlatformContainerDetails
  inspect: ContainerInspect
}) => {
  const t = useTranslations('platformDetails.container.overview')
  const fields = useOverviewFields(hostId, details, inspect)
  return (
    <>
      <PlatformDetailPanel title={t('title')}>
        <OverviewFacts
          label={t('title')}
          fields={fields}
        />
      </PlatformDetailPanel>
      {inspect.health ? (
        <ContainerHealthSection
          health={inspect.health}
          running={isContainerRunning(details.container)}
        />
      ) : null}
    </>
  )
}

export const ContainerOverviewLoading = () => {
  const t = useTranslations('platformDetails.container.overview')
  return (
    <PlatformDetailPanel title={t('title')}>
      <OverviewFactsLoading />
    </PlatformDetailPanel>
  )
}
