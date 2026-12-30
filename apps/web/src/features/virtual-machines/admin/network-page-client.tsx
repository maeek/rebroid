'use client'

import { useState } from 'react'
import { IconPencil, IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import Link from 'next/link'
import { useParams, usePathname, useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice, type NoticeRetry } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { formatBytes } from '@/lib/format-bytes'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { hostNameOf } from '@/shared/ui/data-grid/host-column'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { XmlViewer } from '@/shared/ui/xml-viewer'
import {
  BadgesSkeleton,
  CodePanelSkeleton,
  FieldsPanelSkeleton,
  SettingsSkeleton,
  TableRowsSkeleton,
  TableSkeleton
} from '../loading/vm-skeletons'
import { DetailTableSection } from './detail-table-section'
import { useKnownInventoryItem } from './known-inventory'
import { NetworkConfigEditor, NetworkConfigXmlOnly } from './network-config/network-config-editor'
import { NetworkLeasesSection } from './network-config/network-leases-section'
import { NetworkXmlEditor } from './network-config/network-xml-editor'
import { DeleteNetworksDialog } from './network-delete-dialog'
import {
  networkDhcpRanges,
  networkViewHref,
  networkViews,
  type NetworkView,
  networkPowerAction,
  networkRangeAddress,
  networkStateTone,
  networkPage,
  networksPage
} from './network-model'
import { StopNetworksDialog } from './network-stop-dialog'
import { networkXmlFacts, type NetworkXmlFacts } from './network-xml-facts'
import { useNetworkActions } from './use-network-actions'
import type { NetworkPageData, NetworkRead, NetworkXml } from './network-page-model'
import type {
  VirtualMachineNetwork,
  VirtualMachineNetworkDhcpLease,
  VirtualMachineNetworkList
} from '@/shared/contracts/virtual-machines'

const onOffLabel = (value: boolean | null, t: (key: 'on' | 'off') => string) => {
  if (value === null) return null
  return t(value ? 'on' : 'off')
}

const OverviewSection = ({
  network,
  hostName,
  facts,
  machines,
  outdated
}: {
  network: VirtualMachineNetwork
  hostName: string
  /** Undefined while the XML is read. */
  facts: NetworkXmlFacts | null | undefined
  machines: NetworkPageData['machines']
  outdated: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.networks')
  const tGrid = useTranslations('virtualMachines.admin.networks.grid')
  const actions = useNetworkActions()
  const working = actions.busy.size > 0
  const bridge =
    network.bridge === null
      ? null
      : [
          network.bridge,
          !facts || facts.bridgeStp === null ? null : `stp ${facts.bridgeStp ? 'on' : 'off'}`,
          !facts || facts.bridgeDelaySeconds === null ? null : `delay ${facts.bridgeDelaySeconds}`
        ]
          .filter(Boolean)
          .join(' · ')
  const attached = () => {
    if (machines === undefined) return <Skeleton className='h-5 w-24' />
    if (machines === null) return null
    return (
      <ResourceLink href={networkViewHref(network, 'machines')}>
        {t('detail.attachedCount', { count: machines.length })}
      </ResourceLink>
    )
  }
  const fields: DetailField[] = [
    { label: t('detail.name'), value: network.name, copyValue: network.name },
    {
      label: tGrid('columns.state'),
      value: (
        <MachineStateBadge
          tone={networkStateTone(network.state)}
          label={tGrid(`state.${network.state}`)}
        />
      )
    },
    {
      label: tGrid('columns.host'),
      value: (
        <HostName
          hostId={network.hostId}
          name={hostName}
          linked
        />
      )
    },
    {
      label: tGrid('columns.autostart'),
      value: (
        <MutationSwitch
          aria-label={tGrid('columns.autostart')}
          checked={network.autostart}
          pending={working}
          disabled={outdated}
          onCheckedChange={enabled => void actions.setAutostart(network, enabled)}
        />
      )
    },
    { label: tGrid('columns.forward'), value: network.forward ? tGrid(`forward.${network.forward}`) : null },
    { label: tGrid('columns.bridge'), value: bridge, code: bridge !== null, copyValue: network.bridge ?? undefined },
    {
      label: t('detail.mac'),
      value: facts === undefined ? <Skeleton className='h-5 w-36' /> : (facts?.mac ?? null),
      code: Boolean(facts?.mac),
      copyValue: facts?.mac ?? undefined
    },
    {
      label: t('detail.attached'),
      value: attached()
    },
    { label: t('detail.uuid'), value: network.uuid, copyValue: network.uuid, code: true }
  ]
  return (
    <Section
      surface='panel'
      title={t('detail.overview')}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}

const AddressingSection = ({
  network,
  facts
}: {
  network: VirtualMachineNetwork
  facts: NetworkXmlFacts | null | undefined
}) => {
  const tOnOff = useTranslations('virtualMachines.admin.networks.detail.switch')
  const t = useTranslations('virtualMachines.admin.networks.detail')
  const dhcp = networkDhcpRanges(network)
  const fields: DetailField[] =
    network.ipRanges.length === 0
      ? [{ label: t('ipRanges'), value: null }]
      : [
          ...network.ipRanges.map((range, index) => ({
            label: network.ipRanges.length > 1 ? t('addressNumbered', { number: String(index + 1) }) : t('address'),
            value: `${networkRangeAddress(range)} · ${t(`family.${range.family}`)}`,
            copyValue: networkRangeAddress(range),
            code: true
          })),
          {
            label: t('dhcp'),
            value:
              dhcp.length === 0 ? (
                t('noDhcp')
              ) : (
                <span className='grid'>
                  {dhcp.map(range => (
                    <span
                      key={range}
                      className='font-mono'
                    >
                      {range}
                    </span>
                  ))}
                </span>
              )
          },
          ...(facts?.natPorts
            ? [{ label: t('natPorts'), value: `${facts.natPorts.start} – ${facts.natPorts.end}`, code: true }]
            : []),
          ...(!facts || facts.dns === null ? [] : [{ label: t('dns'), value: onOffLabel(facts.dns, tOnOff) }])
        ]
  return (
    <Section
      surface='panel'
      title={t('addressing')}
      actions={
        <Button
          asChild
          size='sm'
          variant='secondary'
        >
          <Link href={networkViewHref(network, 'configuration')}>
            <IconPencil className='size-4' />
            {t('editConfiguration')}
          </Link>
        </Button>
      }
    >
      <DetailFields fields={fields} />
    </Section>
  )
}

const AttachedMachinesSection = ({
  machines,
  leases,
  retry
}: {
  machines: NetworkPageData['machines']
  /** Undefined while they are read, null when they could not be. */
  leases: VirtualMachineNetworkDhcpLease[] | null | undefined
  retry: NoticeRetry
}) => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  const tGrid = useTranslations('virtualMachines.admin.networks.grid')
  if (machines === null) {
    return (
      <Notice
        tone='warning'
        title={t('attachedUnavailable')}
        retry={retry}
      />
    )
  }
  return (
    <DetailTableSection
      title={t('attached')}
      count={machines && t('attachedCount', { count: machines.length })}
    >
      {machines?.length === 0 ? (
        <p className='p-4 text-sm text-foreground-muted'>{t('attachedNone')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className='hover:bg-transparent'>
              <TableHead className='px-4'>{t('machine')}</TableHead>
              <TableHead className='px-4'>{tGrid('columns.state')}</TableHead>
              <TableHead className='px-4'>{t('addresses')}</TableHead>
              <TableHead className='px-4 text-right'>{t('vcpus')}</TableHead>
              <TableHead className='px-4 text-right'>{t('memory')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {machines ? null : <TableRowsSkeleton columns={5} />}
            {machines?.map(machine => (
              <TableRow key={machine.uuid}>
                <TableCell className='px-4 py-3'>
                  <ResourceLink
                    href={virtualMachineHref(machine.hostId, machine.uuid)}
                    className='truncate'
                  >
                    {machine.displayName ?? machine.name}
                  </ResourceLink>
                </TableCell>
                <TableCell className='px-4 py-3'>
                  <VirtualMachineStateBadge state={virtualMachineState(machine)} />
                </TableCell>
                <TableCell className='px-4 py-3'>
                  <span className='grid gap-0.5'>
                    {machine.macs.map(mac => {
                      const ips = leases?.filter(lease => lease.mac === mac).map(lease => lease.ip) ?? []
                      return (
                        <span
                          key={mac}
                          className='flex flex-wrap items-baseline gap-x-2 text-xs'
                        >
                          {leases === undefined ? (
                            <Skeleton className='h-5 w-24' />
                          ) : (
                            <span className='font-mono text-sm'>{ips.length ? ips.join(', ') : t('noLease')}</span>
                          )}
                          <span className='font-mono text-foreground-muted'>{mac}</span>
                        </span>
                      )
                    })}
                  </span>
                </TableCell>
                <TableCell className='px-4 py-3 text-right tabular-nums'>{machine.vcpus ?? '—'}</TableCell>
                <TableCell className='px-4 py-3 text-right tabular-nums'>
                  {machine.memoryBytes === null ? '—' : <MemoryValue bytes={machine.memoryBytes} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </DetailTableSection>
  )
}

const MemoryValue = ({ bytes }: { bytes: number }) => {
  const locale = useLocale()
  return formatBytes(bytes, { precision: 'compact', locale })
}

const DangerSection = ({
  network,
  machines,
  outdated
}: {
  network: VirtualMachineNetwork
  machines: NetworkPageData['machines']
  outdated: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.networks.delete')
  const router = useRouter()
  const actions = useNetworkActions()
  const [confirming, setConfirming] = useState(false)
  const working = actions.busy.size > 0
  const stopped = network.state === 'inactive'
  const names = machines?.map(machine => machine.displayName ?? machine.name) ?? null

  return (
    <SettingsSection
      title={t('section')}
      tone='danger'
    >
      <SettingsItem description={stopped ? t('sectionDescription', { name: network.name }) : t('stopFirst')}>
        <Button
          type='button'
          variant='danger'
          size='sm'
          disabled={!stopped || working || outdated}
          onClick={() => setConfirming(true)}
        >
          {t('action')}
        </Button>
      </SettingsItem>
      <DeleteNetworksDialog
        networks={confirming ? [network] : null}
        pending={working}
        typedConfirmation
        knownAttached={names}
        onConfirm={() =>
          void actions.remove([network], { refresh: false }).then(removed => {
            if (removed.length === 0) return
            setConfirming(false)
            router.replace(pagePath('/admin/virtual-machines/networks'))
          })
        }
        onOpenChange={open => {
          if (!open) setConfirming(false)
        }}
      />
    </SettingsSection>
  )
}

const NetworkXmlView = ({ xml, retry }: { xml: NetworkXml; retry: NoticeRetry }) => {
  const tXml = useTranslations('virtualMachines.admin.networks.detail.xml')
  if ('xml' in xml) {
    return (
      <XmlViewer
        title={tXml('title')}
        formatLabel={tXml('format')}
        output={xml.xml.xml}
      />
    )
  }
  return (
    <Notice
      tone='warning'
      title={tXml('unavailableTitle')}
      retry={retry}
    />
  )
}

/** The value of a part the server read, undefined while it is read, or null when that failed. */
const readValue = <T,>(read: NetworkRead<T> | undefined): T | null | undefined => {
  if (!read) return undefined
  return 'value' in read ? read.value : null
}

/** The stored XML to edit; the running XML, read-only, when the stored definition could not be read. */
const XmlTab = ({
  network,
  data,
  retry
}: {
  network: VirtualMachineNetwork
  data: NetworkPageData
  retry: NoticeRetry
}) => {
  const config = readValue(data.config)
  if (config === null && data.xml)
    return (
      <NetworkXmlView
        xml={data.xml}
        retry={retry}
      />
    )
  if (!config) return <CodePanelSkeleton />
  return (
    <NetworkXmlEditor
      key={config.revision}
      network={network}
      config={config}
      runningXml={data.xml && 'xml' in data.xml ? data.xml.xml.xml : null}
      attachedCount={data.machines?.length ?? null}
    />
  )
}

const ConfigurationView = ({
  network,
  config,
  attachedCount
}: {
  network: VirtualMachineNetwork
  config: NetworkPageData['config']
  attachedCount: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config')
  if (!config) return <SettingsSkeleton groups={[3, 4]} />
  if (!('value' in config)) {
    return (
      <Notice
        tone='warning'
        title={t('unavailable')}
        description={t('unavailableHint')}
      />
    )
  }
  const { value } = config
  if (value.settings === null) return <NetworkConfigXmlOnly xmlHref={networkViewHref(network, 'xml')} />
  return (
    <NetworkConfigEditor
      key={value.revision}
      network={network}
      config={{ ...value, settings: value.settings }}
      attachedCount={attachedCount}
    />
  )
}

const factsOf = (xml: NetworkPageData['xml']) => {
  if (!xml) return undefined
  return 'xml' in xml ? networkXmlFacts(xml.xml.xml) : null
}

const Content = ({
  data,
  view,
  reading,
  outdated = false
}: {
  data: NetworkPageData
  view: NetworkView
  /** A part of the page has not been read yet, or not again. */
  reading?: boolean
  /** The network is from the list that led here: it shows, and what changes it waits for the server. */
  outdated?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.networks')
  const tGrid = useTranslations('virtualMachines.admin.networks.grid')
  const refresh = useInventoryRefresh(data, reading)
  const retry: NoticeRetry = { onRetry: refresh.onRefresh, pending: refresh.isRefreshing }
  const actions = useNetworkActions()
  const [confirmingStop, setConfirmingStop] = useState(false)
  const { host, network, xml, machines } = data
  const working = actions.busy.size > 0
  const stopping = network ? networkPowerAction(network) === 'stop' : false
  const facts = factsOf(xml)
  const firstRange = network?.ipRanges[0]

  const header = (
    <CompactPageHeader
      page={view === 'overview' ? networkPage : `${networkPage}/${view}`}
      title={network?.name ?? host.name}
      leading={
        <ResourceTile
          type='network'
          size='page'
        />
      }
      breadcrumbRefresh={
        <PlatformPageRefreshButton
          disabled={outdated}
          isRefreshing={refresh.isRefreshing}
          refreshResult={refresh.refreshResult}
          onRefresh={refresh.onRefresh}
        />
      }
      badges={
        network ? (
          <>
            <MachineStateBadge
              tone={networkStateTone(network.state)}
              label={tGrid(`state.${network.state}`)}
            />
            {network.forward ? <Badge variant='neutral'>{tGrid(`forward.${network.forward}`)}</Badge> : null}
            {network.autostart ? <Badge variant='neutral'>{t('detail.autostartBadge')}</Badge> : null}
          </>
        ) : null
      }
      meta={
        network ? (
          <span className='flex flex-wrap gap-x-2'>
            <HostName
              hostId={host.hostId}
              name={host.name}
              linked
            />
            {network.bridge ? <span className='font-mono'>· {network.bridge}</span> : null}
            {firstRange ? <span className='font-mono'>· {networkRangeAddress(firstRange)}</span> : null}
          </span>
        ) : undefined
      }
      actions={
        network ? (
          <MutationButton
            size='sm'
            variant={stopping ? 'secondary' : 'primary'}
            pending={working}
            pendingLabel={t(stopping ? 'stop.stopping' : 'grid.start')}
            disabled={working || outdated}
            onClick={() => (stopping ? setConfirmingStop(true) : void actions.run([network], 'start'))}
          >
            {stopping ? <IconPlayerStopFilled className='size-4' /> : <IconPlayerPlayFilled className='size-4' />}
            {t(stopping ? 'grid.stop' : 'grid.start')}
          </MutationButton>
        ) : null
      }
    />
  )

  return (
    <StandardPage className='gap-2'>
      {header}
      <PageContent>
        <HostReadStatusNotices hosts={[host]} />
        {network?.warning ? (
          <Notice
            tone='warning'
            title={t('detail.warningTitle')}
            description={network.warning.message}
          />
        ) : null}
        {network ? (
          <ResourceNavigation
            label={t('detail.sections')}
            preserveScroll
            items={networkViews.map(item => ({
              id: item,
              label: t(`detail.views.${item}`),
              href: networkViewHref(network, item),
              current: view === item
            }))}
          />
        ) : null}
        {network && view === 'overview' ? (
          <>
            <OverviewSection
              network={network}
              hostName={hostNameOf([{ hostId: host.hostId, name: host.name }], network.hostId)}
              facts={facts}
              machines={machines}
              outdated={outdated}
            />
            <AddressingSection
              network={network}
              facts={facts}
            />
            <DangerSection
              network={network}
              machines={machines}
              outdated={outdated}
            />
          </>
        ) : null}
        {network && view === 'configuration' ? (
          <ConfigurationView
            network={network}
            config={data.config}
            attachedCount={machines?.length ?? null}
          />
        ) : null}
        {network && view === 'leases' ? (
          <NetworkLeasesSection
            network={network}
            leases={readValue(data.leases)}
            machines={machines}
            config={readValue(data.config)}
          />
        ) : null}
        {network && view === 'machines' ? (
          <AttachedMachinesSection
            machines={machines}
            leases={readValue(data.leases)}
            retry={retry}
          />
        ) : null}
        {network && view === 'xml' ? (
          <XmlTab
            network={network}
            data={data}
            retry={retry}
          />
        ) : null}
        {network ? (
          <StopNetworksDialog
            networks={confirmingStop ? [network] : null}
            pending={working}
            onConfirm={() => void actions.run([network], 'stop').then(() => setConfirmingStop(false))}
            onOpenChange={open => {
              if (!open) setConfirmingStop(false)
            }}
          />
        ) : null}
      </PageContent>
    </StandardPage>
  )
}

/** The network page before its read: the heading, the tabs and the skeleton of the tab the address opens. */
const NetworkLoading = () => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  const params = useParams<{ hostId?: string; networkUuid?: string }>()
  const known = useKnownInventoryItem<VirtualMachineNetworkList, NetworkPageData>(networksPage, params.hostId, list => {
    const network = list.networks.find(candidate => candidate.uuid === params.networkUuid?.toLowerCase())
    return network && { host: list.host, network }
  })
  const last = usePathname().split('/').at(-1)
  const view = networkViews.find(item => item === last) ?? 'overview'
  const target = params.hostId && params.networkUuid ? { hostId: params.hostId, uuid: params.networkUuid } : null
  if (known)
    return (
      <Content
        outdated
        data={known}
        view={view}
      />
    )
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page={view === 'overview' ? networkPage : `${networkPage}/${view}`}
        title={<PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='network'
            size='page'
          />
        }
        badges={<BadgesSkeleton count={3} />}
        meta={<Skeleton className='h-4 w-56 max-w-full' />}
        actions={<Skeleton className='h-8 w-20' />}
      />
      <PageContent>
        {target ? (
          <ResourceNavigation
            label={t('sections')}
            preserveScroll
            items={networkViews.map(item => ({
              id: item,
              label: t(`views.${item}`),
              href: networkViewHref(target, item),
              current: view === item
            }))}
          />
        ) : null}
        {view === 'overview' ? (
          <>
            <FieldsPanelSkeleton
              fields={8}
              titleWidth='w-24'
            />
            <FieldsPanelSkeleton
              fields={4}
              titleWidth='w-28'
              action
            />
          </>
        ) : null}
        {view === 'configuration' ? <SettingsSkeleton groups={[3, 4]} /> : null}
        {view === 'leases' || view === 'machines' ? <TableSkeleton rows={4} /> : null}
        {view === 'xml' ? <CodePanelSkeleton /> : null}
      </PageContent>
    </StandardPage>
  )
}

/** Administration → Virtual machines → Networks → one network: its state and addressing, attached machines and XML. */
export const NetworkPageClient = ({
  data,
  view = 'overview',
  reading,
  loading = false,
  requestId
}: {
  data?: NetworkPageData
  view?: NetworkView
  /** A part of the page has not been read yet, or not again. */
  reading?: boolean
  loading?: boolean
  /** Set when the read failed; the page shows the failure instead of the network. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  if (data)
    return (
      <Content
        data={data}
        view={view}
        reading={reading}
      />
    )
  if (loading) return <NetworkLoading />
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page={view === 'overview' ? networkPage : `${networkPage}/${view}`}
        title={<PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='network'
            size='page'
          />
        }
      />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailureTitle')}
        />
      </PageContent>
    </StandardPage>
  )
}
