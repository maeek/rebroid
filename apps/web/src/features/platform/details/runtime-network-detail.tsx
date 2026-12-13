'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconPlugConnectedX, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import { removePlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformLabelsSection } from '@/shared/ui/platform/platform-labels-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { readNetworkInspect } from './inspect/docker-inspect'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { DetachNetworkDialog, type NetworkDetachTarget } from './network-detach/detach-network-dialog'
import { NetworkTopology } from './network-topology/network-topology'
import { buildNetworkTopology } from './network-topology/network-topology-model'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformNetworkDetails } from '@/shared/contracts/platform'

export const RuntimeNetworkDetail = ({
  details,
  egress = null,
  view = 'overview'
}: {
  details: PlatformNetworkDetails
  /** The outbound policy of the device the network belongs to, when the firewall enforces it. */
  egress?: FirewallPolicyApplication | null
  view?: PlatformResourceView
}) => {
  const router = useRouter()
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const network = details.network

  const removeNetwork = async () => {
    setIsRemoving(true)
    try {
      unwrapActionResult(await removePlatformNetworkAction(network.id))
      toast({ title: 'Network removed' })
      router.push('/runtime/networks')
    } catch (error) {
      toast({
        title: 'Could not remove network',
        ...failureToastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <>
      <RuntimeNetworkPageContent
        details={details}
        egress={egress}
        view={view}
        actions={
          <span className='inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1'>
            {network.containers.length > 0 ? (
              <span
                id='network-remove-blocked'
                className='text-xs text-foreground-muted'
              >
                Detach {countLabel(network.containers.length, 'container')} to remove this network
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
              Remove
            </Button>
          </span>
        }
      />

      <ConfirmMutationDialog
        open={removeDialogOpen}
        title={`Remove “${network.name}”?`}
        description='Permanently remove this network from Docker. Docker requires you to detach any containers first.'
        confirmLabel='Remove network'
        pending={isRemoving}
        pendingLabel='Removing…'
        onConfirm={() => void removeNetwork()}
        onOpenChange={setRemoveDialogOpen}
      />
    </>
  )
}

const countLabel = (count: number, singular: string) => `${count} ${count === 1 ? singular : `${singular}s`}`

/** Usable host addresses of an IPv4 CIDR, leaving out the network and broadcast addresses. */
const usableAddresses = (subnet: string) => {
  const match = /^\d{1,3}(?:\.\d{1,3}){3}\/(\d{1,2})$/.exec(subnet)
  if (!match) return null
  const prefix = Number(match[1])
  if (prefix > 32) return null
  return prefix >= 31 ? 2 ** (32 - prefix) : 2 ** (32 - prefix) - 2
}

const NetworkOverview = ({
  details,
  egress
}: {
  details: PlatformNetworkDetails
  egress: FirewallPolicyApplication | null
}) => {
  const { network, relatedContainers } = details
  const [detachTarget, setDetachTarget] = useState<NetworkDetachTarget | null>(null)
  const inspect = useMemo(() => readNetworkInspect(details.inspect), [details.inspect])
  const applicationId = network.labels['com.rebroid.application-id']
  const networkPath = `/runtime/networks/${encodeURIComponent(network.id)}`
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
  const iccOption = inspect.options['com.docker.network.bridge.enable_icc']
  const topology = useMemo(
    () =>
      buildNetworkTopology({
        network,
        containers: relatedContainers.map(container => ({
          ...container,
          address: addresses[container.id]?.ipv4Address ?? null
        })),
        egress
      }),
    [addresses, egress, network, relatedContainers]
  )

  return (
    <>
      <PlatformDetailPanel
        title='Network'
        summary={`${network.driver} · ${network.scope}`}
      >
        <DetailFields
          fields={[
            { label: 'Network name', value: network.name, copyValue: network.name, fullWidth: true },
            { label: 'Driver', value: network.driver },
            { label: 'Scope', value: network.scope },
            ...(applicationId
              ? [
                  {
                    label: 'Device',
                    value: (
                      <ResourceLink href={`/devices/${encodeURIComponent(applicationId)}`}>
                        {relatedContainers.find(container => container.applicationId === applicationId)
                          ?.applicationName ?? applicationId}
                      </ResourceLink>
                    )
                  }
                ]
              : []),
            { label: 'Created', value: formatPlatformDate(network.createdAt) },
            { label: 'Network ID', value: network.id, copyValue: network.id, code: true, fullWidth: true }
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Connections'
        summary={network.internal ? 'No outbound traffic' : (network.gateways[0] ?? network.driver)}
      >
        <NetworkTopology
          topology={topology}
          label={`Network connections of ${network.name}`}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Attached containers'
        summary={countLabel(relatedContainers.length, 'container')}
      >
        {relatedContainers.length ? (
          <RelatedContainersGrid
            containers={relatedContainers}
            relation='application'
            addresses={addresses}
            rowMenuItems={container => (
              <ContextMenuItem
                onSelect={() =>
                  setDetachTarget({
                    network,
                    container,
                    remainingOnNetwork: Math.max(network.containers.length - 1, 0)
                  })
                }
              >
                <IconPlugConnectedX className='size-4' />
                Detach from network
              </ContextMenuItem>
            )}
          />
        ) : (
          <StateView
            kind='empty'
            artwork='inventory'
            title='No local containers are attached to this network.'
          />
        )}
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Addressing'
        phoneOpen={false}
        summary={network.subnets.join(', ') || 'No subnet'}
      >
        <DetailFields
          fields={[
            ...(network.subnets.length
              ? network.subnets.map((subnet, index) => {
                  const usable = usableAddresses(subnet)
                  return {
                    label: network.subnets.length > 1 ? `Subnet ${index + 1}` : 'Subnet',
                    value: usable === null ? subnet : `${subnet} · ${usable.toLocaleString()} usable`,
                    copyValue: subnet,
                    code: true
                  }
                })
              : [{ label: 'Subnet', value: 'None' }]),
            {
              label: 'Gateway',
              value: network.gateways.join(', ') || 'None',
              copyValue: network.gateways.join(', ') || undefined,
              code: network.gateways.length > 0
            },
            {
              label: 'IP range',
              value: inspect.ipRanges.join(', ') || 'Whole subnet',
              code: inspect.ipRanges.length > 0
            },
            { label: 'IPv6', value: inspect.enableIpv6 ? 'On' : 'Off' },
            ...(inspect.ipamDriver ? [{ label: 'IPAM driver', value: inspect.ipamDriver }] : [])
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Isolation'
        phoneOpen={false}
        summary={network.internal ? 'Internal, no outbound traffic' : 'Outbound allowed'}
      >
        <DetailFields
          fields={[
            {
              label: 'Outbound traffic',
              value: network.internal ? 'Blocked · internal network' : 'Allowed · not an internal network'
            },
            { label: 'Attachable', value: network.attachable ? 'Yes' : 'No' },
            { label: 'Ingress', value: network.ingress ? 'Yes' : 'No' },
            ...(iccOption === undefined
              ? []
              : [{ label: 'Inter-container traffic', value: iccOption === 'false' ? 'Blocked' : 'Allowed' }])
          ]}
        />
      </PlatformDetailPanel>

      {Object.keys(inspect.options).length ? (
        <PlatformDetailPanel
          title='Driver options'
          phoneOpen={false}
          summary={countLabel(Object.keys(inspect.options).length, 'option')}
        >
          <DetailFields
            fields={Object.entries(inspect.options).map(([label, value]) => ({
              label,
              value,
              copyValue: value,
              code: true
            }))}
          />
        </PlatformDetailPanel>
      ) : null}

      <PlatformLabelsSection
        labels={network.labels}
        resource='network'
      />
      <InspectTabLink href={platformResourceViewHref(networkPath, 'inspect')} />
      <DetachNetworkDialog
        target={detachTarget}
        onOpenChange={open => {
          if (!open) setDetachTarget(null)
        }}
      />
    </>
  )
}

const NetworkOverviewLoading = () => (
  <>
    {['Network', 'Attached containers'].map(title => (
      <PlatformDetailPanel
        key={title}
        title={title}
      >
        <DetailFields
          loading
          fields={Array.from({ length: 4 }, (_, index) => ({ label: `Field ${index}`, value: null }))}
        />
      </PlatformDetailPanel>
    ))}
  </>
)

export const RuntimeNetworkPageContent = ({
  details,
  egress = null,
  actions,
  view = 'overview',
  loading = false
}: {
  details?: PlatformNetworkDetails
  egress?: FirewallPolicyApplication | null
  actions?: ReactNode
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const network = details?.network
  return (
    <>
      <PageHeader
        section={{ label: 'Docker' }}
        breadcrumbLabel={network ? undefined : 'Network'}
        trail={[{ label: 'Networks', href: '/runtime/networks' }]}
        title={network?.name ?? <Skeleton className='h-9 w-64 max-w-full max-sm:h-7' />}
        badges={
          <>
            {loading ? <Skeleton className='h-5 w-16' /> : null}
            {network?.managed ? <Badge variant='success'>managed</Badge> : null}
            {network ? <Badge variant='neutral'>{network.driver}</Badge> : null}
            {network?.internal ? <Badge variant='neutral'>internal</Badge> : null}
            {network?.attachable ? <Badge variant='neutral'>attachable</Badge> : null}
            {network?.ingress ? <Badge variant='neutral'>ingress</Badge> : null}
          </>
        }
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            <span className='font-mono'>{network?.shortId}</span>
            {network ? <span>· {countLabel(network.containers.length, 'container')} attached</span> : null}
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
              Remove
            </Button>
          )
        }
      />
      <PageContent>
        <PlatformResourceViewNavigation
          label='Network sections'
          path={network ? `/runtime/networks/${encodeURIComponent(network.id)}` : undefined}
          view={view}
        />
        {view === 'inspect' ? (
          <DockerInspectView
            resource='network'
            value={details?.inspect ?? null}
            loading={loading || !details}
          />
        ) : null}
        {view === 'overview' && details && !loading ? (
          <NetworkOverview
            details={details}
            egress={egress}
          />
        ) : null}
        {view === 'overview' && (loading || !details) ? <NetworkOverviewLoading /> : null}
      </PageContent>
    </>
  )
}
