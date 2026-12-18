'use client'

import { useState } from 'react'
import { IconPlayerPlayFilled, IconPlayerStopFilled, IconToggleLeft, IconToggleRight } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { CodeViewer } from '@/shared/ui/code-viewer'
import { DetailFields, loadingDetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { hostNameOf } from './inventory-model'
import { DeleteNetworksDialog } from './network-delete-dialog'
import { networkDhcpRanges, networkPowerAction, networkRangeAddress, networkStateTone } from './network-model'
import { StopNetworksDialog } from './network-stop-dialog'
import { rawMachinePath } from './raw-machines-grid'
import { useNetworkActions } from './use-network-actions'
import type { NetworkPageData } from './network-page-model'
import type { VirtualMachineNetwork } from '@/shared/contracts/virtual-machines'

const OverviewSection = ({ network, hostName }: { network: VirtualMachineNetwork; hostName: string }) => {
  const t = useTranslations('virtualMachines.admin.networks')
  const tGrid = useTranslations('virtualMachines.admin.networks.grid')
  const actions = useNetworkActions()
  const working = actions.busy.size > 0
  const fields: DetailField[] = [
    { label: t('detail.name'), value: network.name, copyValue: network.name },
    { label: tGrid('columns.host'), value: hostName },
    { label: t('detail.uuid'), value: network.uuid, copyValue: network.uuid, code: true },
    {
      label: tGrid('columns.state'),
      value: (
        <MachineStateBadge
          tone={networkStateTone(network.state)}
          label={tGrid(`state.${network.state}`)}
        />
      )
    },
    { label: tGrid('columns.autostart'), value: tGrid(network.autostart ? 'yes' : 'no') },
    { label: tGrid('columns.forward'), value: network.forward ? tGrid(`forward.${network.forward}`) : null },
    { label: tGrid('columns.bridge'), value: network.bridge, code: network.bridge !== null }
  ]
  return (
    <Section
      surface='panel'
      title={t('detail.overview')}
      actions={
        <Button
          size='sm'
          variant='outline'
          disabled={working}
          onClick={() => void actions.setAutostart(network, !network.autostart)}
        >
          {network.autostart ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
          {t(network.autostart ? 'grid.autostartOff' : 'grid.autostartOn')}
        </Button>
      }
    >
      <DetailFields fields={fields} />
    </Section>
  )
}

const AddressingSection = ({ network }: { network: VirtualMachineNetwork }) => {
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
          }
        ]
  return (
    <Section
      surface='panel'
      title={t('addressing')}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}

const AttachedMachinesSection = ({ machines }: { machines: NetworkPageData['machines'] }) => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  return (
    <Section
      surface='panel'
      title={t('attached')}
      description={machines ? t('attachedCount', { count: machines.length }) : undefined}
    >
      {machines === null ? (
        <Notice
          tone='info'
          title={t('attachedUnavailable')}
        />
      ) : null}
      {machines?.length === 0 ? <p className='text-sm text-foreground-muted'>{t('attachedNone')}</p> : null}
      {machines && machines.length > 0 ? (
        <ul className='grid gap-2'>
          {machines.map(machine => (
            <li
              key={machine.uuid}
              className='flex min-w-0 items-center justify-between gap-3'
            >
              <ResourceLink
                href={rawMachinePath(machine)}
                className='truncate'
              >
                {machine.displayName ?? machine.name}
              </ResourceLink>
              <VirtualMachineStateBadge state={virtualMachineState(machine)} />
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  )
}

const DangerSection = ({
  network,
  machines
}: {
  network: VirtualMachineNetwork
  machines: NetworkPageData['machines']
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
          disabled={!stopped || working}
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
            router.replace('/virtual-machines/networks')
          })
        }
        onOpenChange={open => {
          if (!open) setConfirming(false)
        }}
      />
    </SettingsSection>
  )
}

const Content = ({ data }: { data: NetworkPageData }) => {
  const t = useTranslations('virtualMachines.admin.networks')
  const tGrid = useTranslations('virtualMachines.admin.networks.grid')
  const tXml = useTranslations('virtualMachines.admin.networks.detail.xml')
  const refresh = useInventoryRefresh(data)
  const actions = useNetworkActions()
  const [confirmingStop, setConfirmingStop] = useState(false)
  const { host, network, xml, machines } = data
  const working = actions.busy.size > 0
  const stopping = network ? networkPowerAction(network) === 'stop' : false

  const header = (
    <PageHeader
      section={{ label: t('detail.section'), href: '/virtual-machines/networks' }}
      title={network?.name ?? host.name}
      breadcrumbRefresh={
        <PlatformPageRefreshButton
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
      meta={network ? <span className='font-mono'>{network.uuid}</span> : undefined}
      description={t('detail.description', { host: host.name })}
      actions={
        network ? (
          <MutationButton
            size='sm'
            variant={stopping ? 'outline' : 'primary'}
            pending={working}
            pendingLabel={t(stopping ? 'stop.stopping' : 'grid.start')}
            disabled={working}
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
          <>
            <OverviewSection
              network={network}
              hostName={hostNameOf([{ hostId: host.hostId, name: host.name }], network.hostId)}
            />
            <AddressingSection network={network} />
            <AttachedMachinesSection machines={machines} />
            {'xml' in xml ? (
              <CodeViewer
                title={tXml('title')}
                formatLabel={tXml('format')}
                output={xml.xml.xml}
              />
            ) : (
              <Section
                surface='panel'
                title={tXml('title')}
              >
                <Notice
                  tone='warning'
                  title={tXml('unavailableTitle')}
                  description={tXml('unavailableDescription')}
                />
              </Section>
            )}
          </>
        ) : null}
        {network ? (
          <DangerSection
            network={network}
            machines={machines}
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

/** Administration → Virtual machines → Networks → one network: its state and addressing, attached machines and XML. */
export const NetworkPageClient = ({
  data,
  loading = false,
  requestId
}: {
  data?: NetworkPageData
  loading?: boolean
  /** Set when the read failed; the page shows the failure instead of the network. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  if (data) return <Content data={data} />
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: t('section'), href: '/virtual-machines/networks' }}
        title={<PageTitleSkeleton />}
        breadcrumbLabel={t('overview')}
        badges={loading ? <Skeleton className='h-5 w-16' /> : null}
      />
      <PageContent>
        {loading ? (
          <DetailFields
            loading
            fields={loadingDetailFields(7)}
          />
        ) : (
          <PageLoadFailure
            requestId={requestId}
            title={t('loadFailureTitle')}
            description={t('loadFailureDescription')}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}
