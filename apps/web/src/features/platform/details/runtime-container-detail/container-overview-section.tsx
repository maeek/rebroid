'use client'

import { Fragment, useMemo, useState } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { PlatformLabelsSection } from '@/features/platform/details/platform-labels-section'
import { CappedCodeBlock } from '@/features/platform/details/runtime-container-detail/capped-code-block'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { readContainerInspect, type ContainerInspect } from '../inspect/docker-inspect'
import { InspectTabLink } from '../inspect-tab-link'
import { DetachNetworkDialog } from '../network-detach/detach-network-dialog'
import { NetworkTopology } from '../network-topology/network-topology'
import { buildContainerTopology, networkMembers } from '../network-topology/network-topology-model'
import { formatContainerPort } from './container-detail-utils'
import type { NetworkDetachTarget } from '../network-detach/network-detach-plan'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'

type Container = PlatformContainerDetails['container']
type OverviewTranslator = ReturnType<typeof useTranslations<'platformDetails.container.overview'>>

const mountTypes = new Set(['volume', 'bind', 'tmpfs'])

const mountTypeLabel = (t: OverviewTranslator, type: string) =>
  mountTypes.has(type) ? t(`storage.types.${type as 'volume' | 'bind' | 'tmpfs'}`) : type

const stateText = (t: OverviewTranslator, container: Container, inspect: ContainerInspect) => {
  if (container.state === 'exited' && inspect.exitCode !== null) return t('state.exited', { code: inspect.exitCode })
  if (container.state === 'created') return t('state.neverStarted')
  // Docker's own text usually names the health already.
  const named = !inspect.health || container.status.includes(inspect.health)
  return named ? container.status : `${container.status} · ${inspect.health}`
}

/** Docker's restart policy in words; unknown policy names show as Docker reports them. */
const restartPolicyText = (t: OverviewTranslator, policy: ContainerInspect['restartPolicy']) => {
  if (!policy) return t('restartPolicy.notSet')
  if (policy.name === 'no') return t('restartPolicy.no')
  if (policy.maximumRetries) return t('restartPolicy.withRetries', { name: policy.name, count: policy.maximumRetries })
  return policy.name
}

const ContainerPanel = ({ container, inspect }: { container: Container; inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails.container.overview')
  const formatters = useFormatters()
  const stopped = container.state === 'exited' || container.state === 'dead'
  return (
    <PlatformDetailPanel
      title={t('container.title')}
      summary={stateText(t, container, inspect)}
    >
      <DetailFields
        fields={[
          {
            label: t('container.name'),
            value: container.names.join(', '),
            copyValue: container.names.join(', '),
            fullWidth: true
          },
          { label: t('container.state'), value: stateText(t, container, inspect) },
          {
            label: t('container.restartPolicy'),
            value: [
              restartPolicyText(t, inspect.restartPolicy),
              inspect.restartCount ? t('container.restartCount', { count: inspect.restartCount }) : null
            ]
              .filter(Boolean)
              .join(' · ')
          },
          { label: t('container.created'), value: formatters.dateTime(container.createdAt) },
          stopped && inspect.finishedAt
            ? { label: t('container.finished'), value: formatters.dateTime(inspect.finishedAt) }
            : {
                label: t('container.started'),
                value: inspect.startedAt ? formatters.dateTime(inspect.startedAt) : t('container.never')
              },
          ...(inspect.error ? [{ label: t('container.lastError'), value: inspect.error, fullWidth: true }] : []),
          { label: t('container.id'), value: container.id, copyValue: container.id, code: true, fullWidth: true }
        ]}
      />
    </PlatformDetailPanel>
  )
}

const RuntimePanel = ({
  hostId,
  details,
  inspect
}: {
  hostId: string
  details: PlatformContainerDetails
  inspect: ContainerInspect
}) => {
  const t = useTranslations('platformDetails.container.overview')
  const tCommon = useTranslations('common.values')
  const formatters = useFormatters()
  const { container, relatedImage } = details
  const argumentsCount = container.command.trim() ? container.command.trim().split(/\s+/).length - 1 : 0
  const limits = [
    inspect.nanoCpus ? t('runtime.cpuLimit', { cpus: formatters.number(inspect.nanoCpus / 1e9) }) : null,
    inspect.memoryLimitBytes ? t('runtime.memoryLimit', { memory: formatters.bytes(inspect.memoryLimitBytes) }) : null
  ].filter(Boolean)

  const fields: DetailField[] = [
    ...(container.applicationId
      ? [
          {
            label: t('runtime.device'),
            value: (
              <ResourceLink href={resourceMachineHref(container.labels, container.applicationId)}>
                {container.applicationName || container.applicationId}
              </ResourceLink>
            )
          }
        ]
      : []),
    { label: t('runtime.component'), value: container.component ?? tCommon('none') },
    {
      label: t('runtime.image'),
      value: relatedImage ? (
        <ResourceLink
          className='whitespace-normal break-words'
          href={imageHref({ hostId, id: relatedImage.id })}
        >
          {container.image}
        </ResourceLink>
      ) : (
        t('runtime.imageMissing', { image: container.image })
      ),
      copyValue: container.image,
      fullWidth: true
    },
    ...(inspect.user || inspect.workingDir
      ? [
          { label: t('runtime.user'), value: inspect.user ?? t('runtime.imageDefault') },
          { label: t('runtime.workingDir'), value: inspect.workingDir ?? t('runtime.imageDefault'), code: true }
        ]
      : []),
    ...(inspect.privileged ? [{ label: t('runtime.privileged'), value: t('runtime.privilegedValue') }] : []),
    ...(limits.length ? [{ label: t('runtime.limits'), value: limits.join(' · ') }] : [])
  ]

  return (
    <PlatformDetailPanel
      title={t('runtime.title')}
      summary={container.applicationName ?? container.component ?? container.image}
    >
      <DetailFields fields={fields} />
      {inspect.entrypoint ? (
        <CappedCodeBlock
          label={t('runtime.entrypoint')}
          value={inspect.entrypoint}
        />
      ) : null}
      {container.command ? (
        <CappedCodeBlock
          label={t('runtime.command')}
          meta={t('runtime.argumentCount', { count: argumentsCount })}
          value={container.command}
        />
      ) : (
        <DetailFields fields={[{ label: t('runtime.command'), value: tCommon('none') }]} />
      )}
    </PlatformDetailPanel>
  )
}

const NetworkPanel = ({
  hostId,
  details,
  inspect,
  networks,
  egress
}: {
  hostId: string
  details: PlatformContainerDetails
  inspect: ContainerInspect
  networks: PlatformNetworkDetails[]
  egress: FirewallPolicyApplication | null
}) => {
  const t = useTranslations('platformDetails.container.overview')
  const tTopology = useTranslations('platformDetails.topology')
  const { container, relatedNetworks } = details
  const [detachTarget, setDetachTarget] = useState<NetworkDetachTarget | null>(null)
  const ports = container.ports.map(formatContainerPort)
  const unpublished = container.ports.length > 0 && container.ports.every(port => !port.publicPort)
  const firstAddress = inspect.endpoints.find(endpoint => endpoint.ipAddress)?.ipAddress
  const topology = useMemo(
    () =>
      buildContainerTopology({
        t: tTopology,
        hostId,
        container,
        endpoints: inspect.endpoints,
        networks: relatedNetworks,
        members: networkMembers({ hostId, id: container.id }, networks),
        egress
      }),
    [container, egress, hostId, inspect.endpoints, networks, relatedNetworks, tTopology]
  )

  return (
    <PlatformDetailPanel
      title={t('network.title')}
      summary={
        [firstAddress, ports.length ? ports.join(', ') : null].filter(Boolean).join(' · ') || t('network.noNetworks')
      }
    >
      {inspect.endpoints.length === 0 && container.networks.length === 0 ? (
        <p className='text-sm text-foreground-muted'>{t('network.noneAttached')}</p>
      ) : null}
      {topology ? (
        <NetworkTopology
          topology={topology}
          label={t('network.connectionsLabel', { name: container.names[0] ?? container.shortId })}
        />
      ) : null}
      {(inspect.endpoints.length
        ? inspect.endpoints
        : container.networks.map(network => ({
            network,
            ipAddress: null,
            gateway: null,
            macAddress: null,
            aliases: []
          }))
      ).map(endpoint => {
        const related = relatedNetworks.find(network => network.name === endpoint.network)
        return (
          <DetailFields
            key={endpoint.network}
            fields={[
              {
                label: t('network.network'),
                value: related ? (
                  <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
                    <ResourceLink
                      className='whitespace-normal break-words'
                      href={networkHref({ hostId, id: related.id })}
                    >
                      {endpoint.network}
                    </ResourceLink>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      aria-label={t('network.detachFrom', { network: endpoint.network })}
                      onClick={() =>
                        setDetachTarget({
                          hostId,
                          network: related,
                          container,
                          remainingOnNetwork: Math.max(related.containers.length - 1, 0)
                        })
                      }
                    >
                      <IconPlugConnectedX className='size-4' />
                      {t('network.detach')}
                    </Button>
                  </span>
                ) : (
                  endpoint.network
                ),
                copyValue: endpoint.network
              },
              {
                label: t('network.ipAddress'),
                value:
                  endpoint.ipAddress ??
                  (isContainerRunning(container) ? t('network.notAssigned') : t('network.assignedWhenRunning')),
                copyValue: endpoint.ipAddress ?? undefined,
                code: Boolean(endpoint.ipAddress)
              },
              ...(endpoint.gateway ? [{ label: t('network.gateway'), value: endpoint.gateway, code: true }] : []),
              ...(endpoint.macAddress
                ? [{ label: t('network.macAddress'), value: endpoint.macAddress, code: true }]
                : [])
            ]}
          />
        )
      })}
      <DetailFields
        fields={[
          {
            label: t('network.ports'),
            value: ports.length ? (
              <span className='grid gap-0.5'>
                <span className='font-mono'>{ports.join(', ')}</span>
                {unpublished ? (
                  <span className='text-xs text-foreground-muted'>{t('network.notPublished')}</span>
                ) : null}
              </span>
            ) : (
              t('network.noneExposed')
            ),
            copyValue: ports.length ? ports.join(', ') : undefined,
            fullWidth: true
          }
        ]}
      />
      <DetachNetworkDialog
        target={detachTarget}
        onOpenChange={open => {
          if (!open) setDetachTarget(null)
        }}
      />
    </PlatformDetailPanel>
  )
}

const StoragePanel = ({ inspect }: { inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails.container.overview')

  return (
    <PlatformDetailPanel
      title={t('storage.title')}
      phoneOpen={false}
      summary={t('storage.mountCount', { count: inspect.mounts.length })}
    >
      {inspect.mounts.length === 0 ? <p className='text-sm text-foreground-muted'>{t('storage.empty')}</p> : null}
      {inspect.mounts.map(mount => (
        <DetailFields
          key={mount.destination}
          fields={[
            {
              label: mountTypeLabel(t, mount.type),
              value: mount.source ?? t('storage.anonymous'),
              copyValue: mount.source ?? undefined,
              code: true
            },
            {
              label: t('storage.mountedAt'),
              value: t(mount.writable ? 'storage.readWrite' : 'storage.readOnly', { destination: mount.destination }),
              copyValue: mount.destination,
              code: true
            }
          ]}
        />
      ))}
    </PlatformDetailPanel>
  )
}

const EnvironmentPanel = ({ inspect }: { inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails')

  return (
    <PlatformDetailPanel
      title={t('container.overview.environment.title')}
      phoneOpen={false}
      summary={t('container.overview.environment.count', { count: inspect.env.length })}
    >
      {inspect.env.length === 0 ? (
        <p className='text-sm text-foreground-muted'>{t('container.overview.environment.empty')}</p>
      ) : null}
      {inspect.env.length ? (
        <DetailFields
          fields={inspect.env.map(variable => ({
            label: variable.name,
            value: variable.value || t('labels.emptyValue'),
            copyValue: variable.value || undefined,
            code: true,
            fullWidth: variable.value.length > 40
          }))}
        />
      ) : null}
    </PlatformDetailPanel>
  )
}

export const ContainerOverviewContent = ({
  hostId,
  details,
  networks,
  egress
}: {
  hostId: string
  details: PlatformContainerDetails
  networks: PlatformNetworkDetails[]
  egress: FirewallPolicyApplication | null
}) => {
  const inspect = useMemo(() => readContainerInspect(details.inspect), [details.inspect])
  return (
    <Fragment>
      <ContainerPanel
        container={details.container}
        inspect={inspect}
      />
      <RuntimePanel
        hostId={hostId}
        details={details}
        inspect={inspect}
      />
      <NetworkPanel
        hostId={hostId}
        details={details}
        inspect={inspect}
        networks={networks}
        egress={egress}
      />
      <StoragePanel inspect={inspect} />
      <EnvironmentPanel inspect={inspect} />
      <PlatformLabelsSection
        labels={details.container.labels}
        resource='container'
      />
      <InspectTabLink href={containerResourceHref({ hostId, id: details.container.id }, 'inspect')} />
    </Fragment>
  )
}

export const ContainerOverviewLoading = () => {
  const t = useTranslations('platformDetails.container.overview')

  return (
    <>
      <PlatformDetailPanelsLoading titles={[t('container.title'), t('runtime.title'), t('network.title')]} />
      <PlatformLabelsSection
        labels={{}}
        loading
      />
    </>
  )
}
