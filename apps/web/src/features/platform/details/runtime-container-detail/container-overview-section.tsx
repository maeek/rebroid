'use client'

import { Fragment, useMemo, useState } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { CappedCodeBlock } from '@/shared/ui/platform/capped-code-block'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { formatPlatformBytes, formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformLabelsSection } from '@/shared/ui/platform/platform-labels-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { readContainerInspect, type ContainerInspect } from '../inspect/docker-inspect'
import { InspectTabLink } from '../inspect-tab-link'
import { DetachNetworkDialog, type NetworkDetachTarget } from '../network-detach/detach-network-dialog'
import { NetworkTopology } from '../network-topology/network-topology'
import { buildContainerTopology, networkMembers } from '../network-topology/network-topology-model'
import { formatContainerPort } from './container-detail-utils'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'

type Container = PlatformContainerDetails['container']

const mountTypeLabel: Record<string, string> = { volume: 'Volume', bind: 'Bind mount', tmpfs: 'tmpfs' }

const countLabel = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`

const stateText = (container: Container, inspect: ContainerInspect) => {
  if (container.state === 'exited' && inspect.exitCode !== null) return `Exited with code ${inspect.exitCode}`
  if (container.state === 'created') return 'Created, never started'
  return inspect.health ? `${container.status} · ${inspect.health}` : container.status
}

const loadingFields = (count: number): DetailField[] =>
  Array.from({ length: count }, (_, index) => ({ label: `Field ${index}`, value: null }))

const ContainerPanel = ({ container, inspect }: { container: Container; inspect: ContainerInspect }) => {
  const stopped = container.state === 'exited' || container.state === 'dead'
  return (
    <PlatformDetailPanel
      title='Container'
      summary={stateText(container, inspect)}
    >
      <DetailFields
        fields={[
          {
            label: 'Container name',
            value: container.names.join(', '),
            copyValue: container.names.join(', '),
            fullWidth: true
          },
          { label: 'State', value: stateText(container, inspect) },
          {
            label: 'Restart policy',
            value: [
              inspect.restartPolicy ?? 'Not set',
              inspect.restartCount ? countLabel(inspect.restartCount, 'restart') : null
            ]
              .filter(Boolean)
              .join(' · ')
          },
          { label: 'Created', value: formatPlatformDate(container.createdAt) },
          stopped && inspect.finishedAt
            ? { label: 'Finished', value: formatPlatformDate(inspect.finishedAt) }
            : { label: 'Started', value: inspect.startedAt ? formatPlatformDate(inspect.startedAt) : 'Never' },
          ...(inspect.error ? [{ label: 'Last error', value: inspect.error, fullWidth: true }] : []),
          { label: 'Container ID', value: container.id, copyValue: container.id, code: true, fullWidth: true }
        ]}
      />
    </PlatformDetailPanel>
  )
}

const RuntimePanel = ({ details, inspect }: { details: PlatformContainerDetails; inspect: ContainerInspect }) => {
  const { container, relatedImage } = details
  const argumentsCount = container.command.trim() ? container.command.trim().split(/\s+/).length - 1 : 0
  const limits = [
    inspect.nanoCpus ? `${(inspect.nanoCpus / 1e9).toLocaleString()} CPUs` : null,
    inspect.memoryLimitBytes ? `${formatPlatformBytes(inspect.memoryLimitBytes)} memory` : null
  ].filter(Boolean)

  const fields: DetailField[] = [
    ...(container.applicationId
      ? [
          {
            label: 'Device',
            value: (
              <ResourceLink href={`/devices/${encodeURIComponent(container.applicationId)}`}>
                {container.applicationName || container.applicationId}
              </ResourceLink>
            )
          }
        ]
      : []),
    { label: 'Component', value: container.component ?? 'None' },
    {
      label: 'Image',
      value: relatedImage ? (
        <ResourceLink
          className='whitespace-normal break-words'
          href={`/runtime/images/${encodeURIComponent(relatedImage.id)}`}
        >
          {container.image}
        </ResourceLink>
      ) : (
        `${container.image} (no longer present locally)`
      ),
      copyValue: container.image,
      fullWidth: true
    },
    ...(inspect.user || inspect.workingDir
      ? [
          { label: 'User', value: inspect.user ?? 'Image default' },
          { label: 'Working directory', value: inspect.workingDir ?? 'Image default', code: true }
        ]
      : []),
    ...(inspect.privileged ? [{ label: 'Privileged', value: 'Yes, full host device access' }] : []),
    ...(limits.length ? [{ label: 'Limits', value: limits.join(' · ') }] : [])
  ]

  return (
    <PlatformDetailPanel
      title='Runtime'
      summary={container.applicationName ?? container.component ?? container.image}
    >
      <DetailFields fields={fields} />
      {inspect.entrypoint ? (
        <CappedCodeBlock
          label='Entrypoint'
          value={inspect.entrypoint}
        />
      ) : null}
      {container.command ? (
        <CappedCodeBlock
          label='Container command'
          meta={countLabel(argumentsCount, 'argument')}
          value={container.command}
        />
      ) : (
        <DetailFields fields={[{ label: 'Container command', value: 'None' }]} />
      )}
    </PlatformDetailPanel>
  )
}

const NetworkPanel = ({
  details,
  inspect,
  networks,
  egress
}: {
  details: PlatformContainerDetails
  inspect: ContainerInspect
  networks: PlatformNetworkDetails[]
  egress: FirewallPolicyApplication | null
}) => {
  const { container, relatedNetworks } = details
  const [detachTarget, setDetachTarget] = useState<NetworkDetachTarget | null>(null)
  const ports = container.ports.map(formatContainerPort)
  const unpublished = container.ports.length > 0 && container.ports.every(port => !port.publicPort)
  const firstAddress = inspect.endpoints.find(endpoint => endpoint.ipAddress)?.ipAddress
  const topology = useMemo(
    () =>
      buildContainerTopology({
        container,
        endpoints: inspect.endpoints,
        networks: relatedNetworks,
        members: networkMembers(container.id, networks),
        egress
      }),
    [container, egress, inspect.endpoints, networks, relatedNetworks]
  )

  return (
    <PlatformDetailPanel
      title='Network'
      summary={[firstAddress, ports.length ? ports.join(', ') : null].filter(Boolean).join(' · ') || 'No networks'}
    >
      {inspect.endpoints.length === 0 && container.networks.length === 0 ? (
        <p className='text-sm text-foreground-muted'>No networks attached.</p>
      ) : null}
      {topology ? (
        <NetworkTopology
          topology={topology}
          label={`Network connections of ${container.names[0] ?? container.shortId}`}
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
                label: 'Network',
                value: related ? (
                  <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
                    <ResourceLink
                      className='whitespace-normal break-words'
                      href={`/runtime/networks/${encodeURIComponent(related.id)}`}
                    >
                      {endpoint.network}
                    </ResourceLink>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      aria-label={`Detach from ${endpoint.network}`}
                      onClick={() =>
                        setDetachTarget({
                          network: related,
                          container,
                          remainingOnNetwork: Math.max(related.containers.length - 1, 0)
                        })
                      }
                    >
                      <IconPlugConnectedX className='size-4' />
                      Detach
                    </Button>
                  </span>
                ) : (
                  endpoint.network
                ),
                copyValue: endpoint.network
              },
              {
                label: 'IP address',
                value: endpoint.ipAddress ?? (container.state === 'running' ? 'Not assigned' : 'Assigned when running'),
                copyValue: endpoint.ipAddress ?? undefined,
                code: Boolean(endpoint.ipAddress)
              },
              ...(endpoint.gateway ? [{ label: 'Gateway', value: endpoint.gateway, code: true }] : []),
              ...(endpoint.macAddress ? [{ label: 'MAC address', value: endpoint.macAddress, code: true }] : [])
            ]}
          />
        )
      })}
      <DetailFields
        fields={[
          {
            label: 'Ports',
            value: ports.length ? (
              <span className='grid gap-0.5'>
                <span className='font-mono'>{ports.join(', ')}</span>
                {unpublished ? <span className='text-xs text-foreground-muted'>Not published to the host</span> : null}
              </span>
            ) : (
              'None exposed'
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

const StoragePanel = ({ inspect }: { inspect: ContainerInspect }) => (
  <PlatformDetailPanel
    title='Storage'
    phoneOpen={false}
    summary={inspect.mounts.length ? countLabel(inspect.mounts.length, 'mount') : 'No mounts'}
  >
    {inspect.mounts.length === 0 ? <p className='text-sm text-foreground-muted'>No volumes or mounts.</p> : null}
    {inspect.mounts.map(mount => (
      <DetailFields
        key={mount.destination}
        fields={[
          {
            label: mountTypeLabel[mount.type] ?? mount.type,
            value: mount.source ?? 'Anonymous',
            copyValue: mount.source ?? undefined,
            code: true
          },
          {
            label: 'Mounted at',
            value: `${mount.destination} · ${mount.writable ? 'read-write' : 'read-only'}`,
            copyValue: mount.destination,
            code: true
          }
        ]}
      />
    ))}
  </PlatformDetailPanel>
)

const EnvironmentPanel = ({ inspect }: { inspect: ContainerInspect }) => (
  <PlatformDetailPanel
    title='Environment'
    phoneOpen={false}
    summary={countLabel(inspect.env.length, 'variable')}
  >
    {inspect.env.length === 0 ? <p className='text-sm text-foreground-muted'>No environment variables.</p> : null}
    {inspect.env.length ? (
      <DetailFields
        fields={inspect.env.map(variable => ({
          label: variable.name,
          value: variable.value || 'Empty',
          copyValue: variable.value || undefined,
          code: true,
          fullWidth: variable.value.length > 40
        }))}
      />
    ) : null}
  </PlatformDetailPanel>
)

export const ContainerOverviewContent = ({
  details,
  networks,
  egress
}: {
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
        details={details}
        inspect={inspect}
      />
      <NetworkPanel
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
      <InspectTabLink href={containerResourceHref(details.container.id, 'inspect')} />
    </Fragment>
  )
}

export const ContainerOverviewLoading = () => (
  <>
    {['Container', 'Runtime', 'Network'].map(title => (
      <PlatformDetailPanel
        key={title}
        title={title}
      >
        <DetailFields
          loading
          fields={loadingFields(4)}
        />
      </PlatformDetailPanel>
    ))}
    <PlatformLabelsSection
      labels={{}}
      loading
    />
  </>
)
