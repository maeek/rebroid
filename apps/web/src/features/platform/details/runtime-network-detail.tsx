'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconPlugConnectedX, IconTrash } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformLabelsSection } from '@/features/platform/details/platform-labels-section'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { useAction } from '@/hooks/use-action'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { removePlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { networkHref } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import {
  platformResourceSections,
  platformResourceViewHref,
  platformResourceViewPage,
  type PlatformResourceView
} from '@/shared/model/platform/platform-resource-view'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { forgetDockerList } from '@/shared/model/platform/seen-docker-lists'
import { pagePath } from '@/shared/navigation/path'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import { OverviewFacts, OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { readNetworkInspect, type NetworkInspect } from './inspect/docker-inspect'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { ConnectNetworkButton } from './network-connect/connect-network-button'
import { isJoinableNetwork } from './network-connect/network-connect-model'
import { DetachNetworkDialog } from './network-detach/detach-network-dialog'
import { NetworkTopology } from './network-topology/network-topology'
import { buildNetworkTopology, noNetworking } from './network-topology/network-topology-model'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import { DriverOptionsPanel } from './variables-panel'
import type { NetworkDetachTarget } from './network-detach/network-detach-plan'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformNetwork, PlatformNetworkDetails } from '@/shared/contracts/platform'
import type { Streamed } from '@/shared/model/streamed'
import type { Route } from 'next'

/** The network's page. It shows the section the address names and stays mounted while that changes. */
export const RuntimeNetworkDetail = ({
  hostId,
  hostName,
  details,
  egress
}: {
  hostId: string
  /** Named only when there is more than one Docker host. */
  hostName?: Streamed<string | null>
  details: PlatformNetworkDetails
  /** The outbound policy of the device the network belongs to, when the firewall enforces it. */
  egress?: Streamed<FirewallPolicyApplication | null>
}) => {
  const t = useTranslations('platformDetails')
  const client = useQueryClient()
  const router = useRouter()
  const view = useRouteSection(platformResourceSections)
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const { run, pending: isRemoving } = useAction()
  const network = details.network
  const { data: shownHostName = null } = useStreamed(hostName)
  const { data: policy = null } = useStreamed(egress)

  const removeNetwork = () =>
    run(
      async () => {
        unwrapActionResult(await removePlatformNetworkAction({ hostId, id: network.id }))
        toast({ title: t('network.removed') })
        forgetDockerList(client, 'networks')
        router.push(pagePath('/admin/docker/networks'))
      },
      { failed: t('network.removeError') }
    )

  return (
    <>
      <RuntimeNetworkPageContent
        hostId={hostId}
        hostName={shownHostName}
        details={details}
        egress={policy}
        view={view}
        actions={
          <span className='inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1'>
            {network.containers.length > 0 ? (
              <span
                id='network-remove-blocked'
                className='text-xs text-foreground-muted'
              >
                {t('network.removeBlocked', { count: network.containers.length })}
              </span>
            ) : null}
            <Button
              type='button'
              variant='danger'
              aria-describedby={network.containers.length > 0 ? 'network-remove-blocked' : undefined}
              disabled={isRemoving || network.containers.length > 0}
              onClick={() => setRemoveDialogOpen(true)}
            >
              <IconTrash className='size-4' />
              {t('resource.remove')}
            </Button>
          </span>
        }
      />

      <ConfirmMutationDialog
        open={removeDialogOpen}
        title={t('resource.removeTitle', { name: network.name })}
        confirmLabel={t('network.removeConfirm')}
        description={t('network.removeDescription')}
        pending={isRemoving}
        pendingLabel={t('resource.removing')}
        onConfirm={() => void removeNetwork()}
        onOpenChange={setRemoveDialogOpen}
      />
    </>
  )
}

/** Usable host addresses of an IPv4 CIDR, leaving out the network and broadcast addresses. */
const usableAddresses = (subnet: string) => {
  const match = /^\d{1,3}(?:\.\d{1,3}){3}\/(\d{1,2})$/.exec(subnet)
  if (!match) return null
  const prefix = Number(match[1])
  if (prefix > 32) return null
  return prefix >= 31 ? 2 ** (32 - prefix) : 2 ** (32 - prefix) - 2
}

const useNetworkFacts = ({
  hostId,
  details,
  inspect
}: {
  hostId: string
  details: PlatformNetworkDetails
  inspect: NetworkInspect
}): DetailField[] => {
  const t = useTranslations('platformDetails.network')
  const tFields = useTranslations('platformDetails.fields')
  const tValues = useTranslations('platformDetails.values')
  const tCommon = useTranslations('common.values')
  const formatters = useFormatters()
  const { network, relatedContainers } = details
  // The label of a network on another host names a machine of the Rebroid there.
  const applicationId = isLocalDockerHost(hostId) ? network.labels['com.rebroid.application-id'] : undefined
  const optionCount = Object.keys(inspect.options).length
  const outbound = !network.internal && !noNetworking(network)
  const subnets = network.subnets.map(subnet => {
    const usable = usableAddresses(subnet)
    return usable === null ? subnet : t('subnetUsable', { subnet, usable: formatters.number(usable) })
  })

  return [
    {
      label: t('subnet'),
      value: subnets.join('\n') || tCommon('none'),
      copyValue: network.subnets.join('\n') || undefined
    },
    {
      label: t('gateway'),
      value: network.gateways.join('\n') || tCommon('none'),
      copyValue: network.gateways.join('\n') || undefined,
      code: network.gateways.length > 0
    },
    { label: t('outboundTraffic'), value: outbound ? tValues('allowed') : tValues('blocked') },
    { label: t('ipv6'), value: inspect.enableIpv6 ? tValues('on') : tValues('off') },
    ...(applicationId
      ? [
          {
            label: tFields('device'),
            value: (
              <ResourceLink href={resourceMachineHref(network.labels, applicationId)}>
                {relatedContainers.find(container => container.applicationId === applicationId)?.applicationName ??
                  applicationId}
              </ResourceLink>
            )
          }
        ]
      : []),
    { label: tFields('created'), value: formatters.dateTime(network.createdAt) },
    ...(optionCount
      ? [
          {
            label: t('driverOptions'),
            value: (
              <ResourceLink href={platformResourceViewHref(networkHref({ hostId, id: network.id }), 'configuration')}>
                {t('optionCount', { count: optionCount })}
              </ResourceLink>
            )
          }
        ]
      : [])
  ]
}

/** Who is in the network: drawn with the way out, and listed. */
const NetworkContainers = ({
  hostId,
  details,
  inspect,
  egress
}: {
  hostId: string
  details: PlatformNetworkDetails
  inspect: NetworkInspect
  egress: FirewallPolicyApplication | null
}) => {
  const t = useTranslations('platformDetails')
  const tTopology = useTranslations('platformDetails.topology')
  const { network, relatedContainers } = details
  const [detachTarget, setDetachTarget] = useState<NetworkDetachTarget | null>(null)
  const addresses = useMemo(
    () =>
      Object.fromEntries(
        inspect.endpoints.map(endpoint => [
          endpoint.id,
          { ipv4Address: endpoint.ipv4Address, macAddress: endpoint.macAddress }
        ])
      ),
    [inspect]
  )
  const topology = useMemo(
    () =>
      buildNetworkTopology({
        t: tTopology,
        hostId,
        network,
        containers: relatedContainers.map(container => ({
          ...container,
          address: addresses[container.id]?.ipv4Address ?? null
        })),
        egress
      }),
    [addresses, egress, hostId, network, relatedContainers, tTopology]
  )

  return (
    <>
      {relatedContainers.length ? (
        <PlatformDetailPanel
          title={t('network.connections')}
          summary={network.gateways[0] ?? network.driver}
        >
          <NetworkTopology
            topology={topology}
            label={t('network.connectionsLabel', { name: network.name })}
          />
        </PlatformDetailPanel>
      ) : null}

      <PlatformDetailPanel
        title={t('network.attachedContainers')}
        summary={t('containerCount', { count: relatedContainers.length })}
        actions={isJoinableNetwork(network) ? <ConnectNetworkButton target={{ hostId, network }} /> : undefined}
      >
        {relatedContainers.length ? (
          <RelatedContainersGrid
            hostId={hostId}
            containers={relatedContainers}
            relation='application'
            addresses={addresses}
            rowMenuItems={container => (
              <ContextMenuItem
                onSelect={() =>
                  setDetachTarget({
                    hostId,
                    network,
                    container,
                    remainingOnNetwork: Math.max(network.containers.length - 1, 0)
                  })
                }
              >
                <IconPlugConnectedX className='size-4' />
                {t('network.detach')}
              </ContextMenuItem>
            )}
          />
        ) : (
          <p className='text-sm text-foreground-muted'>{t('network.noContainers')}</p>
        )}
      </PlatformDetailPanel>
      <DetachNetworkDialog
        target={detachTarget}
        onOpenChange={open => {
          if (!open) setDetachTarget(null)
        }}
      />
    </>
  )
}

const NetworkOverview = (props: {
  hostId: string
  details: PlatformNetworkDetails
  inspect: NetworkInspect
  egress: FirewallPolicyApplication | null
}) => {
  const t = useTranslations('platformDetails.resource')
  const fields = useNetworkFacts(props)
  return (
    <>
      <PlatformDetailPanel title={t('details')}>
        <OverviewFacts
          label={t('details')}
          fields={fields}
        />
      </PlatformDetailPanel>
      <NetworkContainers {...props} />
    </>
  )
}

const NetworkOverviewLoading = () => {
  const t = useTranslations('platformDetails')
  return (
    <>
      <PlatformDetailPanel title={t('resource.details')}>
        <OverviewFactsLoading fields={5} />
      </PlatformDetailPanel>
      <PlatformDetailPanelsLoading titles={[t('network.attachedContainers')]} />
    </>
  )
}

const NetworkSettingsPanel = ({ network, inspect }: { network: PlatformNetwork; inspect: NetworkInspect }) => {
  const t = useTranslations('platformDetails.network')
  const tValues = useTranslations('platformDetails.values')
  const tCommon = useTranslations('common.values')
  const betweenContainers = inspect.options['com.docker.network.bridge.enable_icc']
  return (
    <PlatformDetailPanel
      title={t('settings')}
      summary={`${network.driver} · ${network.scope}`}
    >
      <DetailFields
        fields={[
          { label: t('driver'), value: network.driver },
          { label: t('scope'), value: network.scope },
          ...(network.subnets.length
            ? [
                {
                  label: t('ipRange'),
                  value: inspect.ipRanges.join(', ') || t('wholeSubnet'),
                  code: inspect.ipRanges.length > 0
                }
              ]
            : []),
          ...(inspect.ipamDriver ? [{ label: t('ipamDriver'), value: inspect.ipamDriver }] : []),
          { label: t('attachable'), value: network.attachable ? tCommon('yes') : tCommon('no') },
          { label: t('ingress'), value: network.ingress ? tCommon('yes') : tCommon('no') },
          ...(betweenContainers === undefined
            ? []
            : [
                {
                  label: t('interContainer'),
                  value: betweenContainers === 'false' ? tValues('blocked') : tValues('allowed')
                }
              ]),
          { label: t('id'), value: network.id, copyValue: network.id, code: true, fullWidth: true }
        ]}
      />
    </PlatformDetailPanel>
  )
}

/** How the network was created. */
const NetworkConfiguration = ({
  hostId,
  network,
  inspect
}: {
  hostId: string
  network: PlatformNetwork
  inspect: NetworkInspect
}) => (
  <>
    <NetworkSettingsPanel
      network={network}
      inspect={inspect}
    />
    <DriverOptionsPanel options={inspect.options} />
    <PlatformLabelsSection
      labels={network.labels}
      resource='network'
    />
    <InspectTabLink href={platformResourceViewHref(networkHref({ hostId, id: network.id }), 'inspect')} />
  </>
)

const NetworkConfigurationLoading = () => {
  const t = useTranslations('platformDetails')
  return <PlatformDetailPanelsLoading titles={[t('network.settings'), t('labels.title')]} />
}

export const RuntimeNetworkPageContent = ({
  hostId,
  hostName = null,
  details,
  known,
  path = hostId && details ? networkHref({ hostId, id: details.network.id }) : undefined,
  egress = null,
  actions,
  view = 'overview',
  loading = false
}: {
  hostId?: string
  hostName?: string | null
  details?: PlatformNetworkDetails
  /** The network as a list showed it, for the heading while the details load. */
  known?: PlatformNetwork
  /** The page of the network, which its sections are links to. */
  path?: Route
  egress?: FirewallPolicyApplication | null
  actions?: ReactNode
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails')
  const network = details?.network ?? known
  const inspect = useMemo(() => readNetworkInspect(details?.inspect), [details?.inspect])
  return (
    <>
      <PageHeader
        page={platformResourceViewPage('/admin/docker/networks/[hostId]/[id]', view)}
        title={network?.name ?? <PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='network'
            size='page'
          />
        }
        resource={network && hostName ? `${network.name} · ${hostName}` : undefined}
        badges={
          <>
            {loading && !network ? <Skeleton className='h-5 w-16' /> : null}
            {network?.managed ? <Badge variant='success'>{t('badges.managed')}</Badge> : null}
            {network ? <Badge variant='neutral'>{network.driver}</Badge> : null}
            {network?.internal ? <Badge variant='neutral'>{t('badges.internal')}</Badge> : null}
            {network?.attachable ? <Badge variant='neutral'>{t('badges.attachable')}</Badge> : null}
            {network?.ingress ? <Badge variant='neutral'>{t('badges.ingress')}</Badge> : null}
          </>
        }
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            {hostId && hostName ? (
              <HostName
                hostId={hostId}
                name={hostName}
              />
            ) : null}
            <span className='font-mono'>{network?.shortId}</span>
            {network ? <span>{`· ${t('network.attachedCount', { count: network.containers.length })}`}</span> : null}
          </span>
        }
        actions={
          actions ?? (
            <Button
              type='button'
              variant='danger'
              disabled
            >
              <IconTrash className='size-4' />
              {t('resource.remove')}
            </Button>
          )
        }
      />
      <PageContent>
        <PlatformResourceViewNavigation
          resource='network'
          path={path}
          view={view}
        />
        {view === 'inspect' ? (
          <DockerInspectView
            resource='network'
            value={details?.inspect ?? null}
            loading={loading || !details}
          />
        ) : null}
        {view === 'overview' && hostId && details && !loading ? (
          <NetworkOverview
            hostId={hostId}
            details={details}
            inspect={inspect}
            egress={egress}
          />
        ) : null}
        {view === 'overview' && (loading || !details) ? <NetworkOverviewLoading /> : null}
        {view === 'configuration' && hostId && network && !loading ? (
          <NetworkConfiguration
            hostId={hostId}
            network={network}
            inspect={inspect}
          />
        ) : null}
        {view === 'configuration' && (loading || !details) ? <NetworkConfigurationLoading /> : null}
      </PageContent>
    </>
  )
}
