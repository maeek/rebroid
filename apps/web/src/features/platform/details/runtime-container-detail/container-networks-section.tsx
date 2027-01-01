'use client'

import { useMemo, useState } from 'react'
import { IconPlugConnectedX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { exclusiveNetworkMode } from '@/shared/model/platform/container-network-mode'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ConnectNetworkButton } from '../network-connect/connect-network-button'
import { isConnectable } from '../network-connect/network-connect-model'
import { DetachNetworkDialog } from '../network-detach/detach-network-dialog'
import { NetworkTopology } from '../network-topology/network-topology'
import { buildContainerTopology, networkMembers } from '../network-topology/network-topology-model'
import { formatContainerPort } from './container-detail-utils'
import type { NetworkDetachTarget } from '../network-detach/network-detach-plan'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformContainerDetails, PlatformNetwork, PlatformNetworkDetails } from '@/shared/contracts/platform'
import type { ContainerInspect, ContainerInspectEndpoint } from '@/shared/model/platform/docker-inspect'

const sharedContainerPrefix = 'container:'

/** Networks that Docker names without an endpoint, such as those of a container that has never run. */
const endpointsOf = ({ container }: PlatformContainerDetails, inspect: ContainerInspect): ContainerInspectEndpoint[] =>
  inspect.endpoints.length
    ? inspect.endpoints
    : container.networks.map(network => ({
        network,
        ipAddress: null,
        gateway: null,
        ipv6Address: null,
        ipv6Gateway: null,
        macAddress: null,
        aliases: [],
        fixedAddress: false
      }))

const Connection = ({
  hostId,
  containerId,
  endpoint,
  network,
  running,
  onDetach
}: {
  hostId: string
  containerId: string
  endpoint: ContainerInspectEndpoint
  network?: PlatformNetwork
  running: boolean
  onDetach: (network: PlatformNetwork) => void
}) => {
  const t = useTranslations('platformDetails.container.networks')
  const address = endpoint.ipAddress ?? endpoint.ipv6Address
  const missingAddress = () => {
    if (network?.driver === 'host') return t('hostAddress')
    return running ? t('notAssigned') : t('assignedWhenRunning')
  }
  const fixed = endpoint.fixedAddress ? t('fixed') : null
  // The engine adds the container's own id to its names, which tells nobody anything.
  const aliases = endpoint.aliases.filter(alias => !containerId.startsWith(alias))

  return (
    <li className='grid gap-3 border-t border-surface-border/45 pt-4 first:border-t-0 first:pt-0'>
      <div className='flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        <h3 className='min-w-0 font-medium [overflow-wrap:anywhere]'>
          {network ? (
            <ResourceLink href={networkHref({ hostId, id: network.id })}>{endpoint.network}</ResourceLink>
          ) : (
            endpoint.network
          )}
        </h3>
        {network ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-label={t('detachFrom', { network: endpoint.network })}
            onClick={() => onDetach(network)}
          >
            <IconPlugConnectedX className='size-4' />
            {t('detach')}
          </Button>
        ) : null}
      </div>
      <DetailFields
        fields={[
          ...(endpoint.ipAddress || !address
            ? [
                {
                  label: t('ipAddress'),
                  value: endpoint.ipAddress ? (
                    <>
                      <span className='font-mono'>{endpoint.ipAddress}</span>
                      {fixed ? <span className='text-foreground-muted'>{` · ${fixed}`}</span> : null}
                    </>
                  ) : (
                    missingAddress()
                  ),
                  copyValue: endpoint.ipAddress?.split('/')[0]
                }
              ]
            : []),
          ...(endpoint.gateway ? [{ label: t('gateway'), value: endpoint.gateway, code: true }] : []),
          ...(endpoint.ipv6Address
            ? [
                {
                  label: t('ipv6Address'),
                  value: endpoint.ipv6Address,
                  copyValue: endpoint.ipv6Address.split('/')[0],
                  code: true
                }
              ]
            : []),
          ...(endpoint.ipv6Gateway ? [{ label: t('ipv6Gateway'), value: endpoint.ipv6Gateway, code: true }] : []),
          ...(endpoint.macAddress
            ? [{ label: t('macAddress'), value: endpoint.macAddress, copyValue: endpoint.macAddress, code: true }]
            : []),
          ...(aliases.length ? [{ label: t('aliases'), value: aliases.join(', '), code: true }] : [])
        ]}
      />
    </li>
  )
}

const PortsPanel = ({ container }: { container: PlatformContainerDetails['container'] }) => {
  const t = useTranslations('platformDetails.container.networks')
  const ports = [...new Set(container.ports.map(formatContainerPort))]
  const unpublished = ports.length > 0 && container.ports.every(port => !port.publicPort)
  return (
    <PlatformDetailPanel
      title={t('ports')}
      summary={ports.join(', ') || t('noneExposed')}
    >
      {ports.length ? (
        <ul className='grid gap-1 font-mono text-sm leading-6 touch:text-base/6'>
          {ports.map(port => (
            <li key={port}>{port}</li>
          ))}
        </ul>
      ) : (
        <p className='text-sm text-foreground-muted'>{t('noneExposed')}</p>
      )}
      {unpublished ? <p className='text-sm text-foreground-muted'>{t('notPublished')}</p> : null}
    </PlatformDetailPanel>
  )
}

/** The networks of the container, drawn and listed, with its ports. */
export const ContainerNetworksSection = ({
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
  const t = useTranslations('platformDetails.container.networks')
  const tTopology = useTranslations('platformDetails.topology')
  const { container, relatedNetworks } = details
  const [detachTarget, setDetachTarget] = useState<NetworkDetachTarget | null>(null)
  const endpoints = endpointsOf(details, inspect)
  const sharedContainer = inspect.networkMode?.startsWith(sharedContainerPrefix)
    ? inspect.networkMode.slice(sharedContainerPrefix.length)
    : null
  const exclusiveMode = exclusiveNetworkMode(inspect.networkMode)
  const connectable = isConnectable({ ...container, ownService: details.access?.ownService })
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
    <>
      <PlatformDetailPanel
        title={t('connections')}
        summary={endpoints.map(endpoint => endpoint.network).join(', ') || t('noneAttached')}
        actions={connectable && !exclusiveMode ? <ConnectNetworkButton target={{ hostId, container }} /> : undefined}
      >
        {topology ? (
          <NetworkTopology
            topology={topology}
            label={t('connectionsLabel', { name: container.names[0] ?? container.shortId })}
          />
        ) : null}
        {endpoints.length ? (
          <ul className='grid gap-4'>
            {endpoints.map(endpoint => (
              <Connection
                key={endpoint.network}
                hostId={hostId}
                containerId={container.id}
                endpoint={endpoint}
                network={relatedNetworks.find(network => network.name === endpoint.network)}
                running={isContainerRunning(container)}
                onDetach={network =>
                  setDetachTarget({
                    hostId,
                    network,
                    container,
                    remainingOnNetwork: Math.max(network.containers.length - 1, 0)
                  })
                }
              />
            ))}
          </ul>
        ) : (
          <p className='text-sm text-foreground-muted'>
            {sharedContainer
              ? t.rich('sharedWith', {
                  link: () => (
                    <ResourceLink
                      className='font-mono'
                      href={containerResourceHref({ hostId, id: sharedContainer }, 'networks')}
                    >
                      {sharedContainer.slice(0, 12)}
                    </ResourceLink>
                  )
                })
              : t('noneAttached')}
          </p>
        )}
        {connectable && (exclusiveMode === 'host' || exclusiveMode === 'none') ? (
          <p className='text-sm text-foreground-muted'>{t(`${exclusiveMode}Mode`)}</p>
        ) : null}
      </PlatformDetailPanel>
      <PortsPanel container={container} />
      <DetachNetworkDialog
        target={detachTarget}
        onOpenChange={open => {
          if (!open) setDetachTarget(null)
        }}
      />
    </>
  )
}

export const ContainerNetworksLoading = () => {
  const t = useTranslations('platformDetails.container.networks')
  return <PlatformDetailPanelsLoading titles={[t('connections'), t('ports')]} />
}
