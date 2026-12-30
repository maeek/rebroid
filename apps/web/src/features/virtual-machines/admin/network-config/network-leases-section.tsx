'use client'

import { IconPin } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { updateVirtualMachineNetworkConfigAction } from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { TableRowsSkeleton } from '../../loading/vm-skeletons'
import { DetailTableSection } from '../detail-table-section'
import { ipv4Subnet, ipv4Value, type NetworkSettings } from './network-settings-model'
import type { NetworkAttachedMachine } from '../network-page-model'
import type {
  VirtualMachineNetwork,
  VirtualMachineNetworkConfig,
  VirtualMachineNetworkDhcpLease
} from '@/shared/contracts/virtual-machines'

type Lease = VirtualMachineNetworkDhcpLease

/** The index of the IPv4 range whose DHCP server could hand out the lease's address, or -1. */
const rangeOfLease = (settings: NetworkSettings, lease: Lease) =>
  settings.ips.findIndex(ip => {
    if (ip.family !== 'ipv4' || lease.family !== 'ipv4' || !ip.dhcp) return false
    const subnet = ipv4Subnet(ip)
    const value = ipv4Value(lease.ip)
    return subnet !== null && value !== null && value >= subnet.first && value <= subnet.last
  })

/** Whether the network already gives this lease's MAC a fixed address. */
const isReserved = (settings: NetworkSettings, lease: Lease) =>
  settings.ips.some(ip => ip.dhcp?.hosts.some(host => host.mac !== null && host.mac === lease.mac))

/** The settings with the lease turned into a fixed lease of its range. */
const reserve = (settings: NetworkSettings, lease: Lease, index: number): NetworkSettings => ({
  ...settings,
  ips: settings.ips.map((ip, at) =>
    at === index && ip.dhcp
      ? {
          ...ip,
          dhcp: {
            ...ip.dhcp,
            hosts: [...ip.dhcp.hosts, { mac: lease.mac, name: lease.hostname, ip: lease.ip }]
          }
        }
      : ip
  )
})

/**
 * The addresses the network's DHCP server handed out, with the machine each one belongs to. An IPv4 lease can be
 * pinned: it becomes a fixed lease, so the machine keeps its address.
 */
export const NetworkLeasesSection = ({
  network,
  leases,
  machines,
  config
}: {
  network: VirtualMachineNetwork
  /** Each is undefined while it is read, and null when it could not be. */
  leases: Lease[] | null | undefined
  machines: NetworkAttachedMachine[] | null | undefined
  config: VirtualMachineNetworkConfig | null | undefined
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.leases')
  const router = useRouter()
  const { run, pending, pendingKey } = useAction<string>()
  const byMac = new Map(machines?.flatMap(machine => machine.macs.map(mac => [mac, machine] as const)) ?? [])
  const settings = config?.settings ?? null

  if (leases === null) {
    return (
      <Notice
        tone='warning'
        title={t('unavailable')}
        description={t('unavailableHint')}
      />
    )
  }

  const pin = async (lease: Lease, index: number) => {
    if (!config || !settings) return
    await run(
      async () => {
        unwrapActionResult(
          await updateVirtualMachineNetworkConfigAction(network.hostId, network.uuid, {
            expectedRevision: config.revision,
            settings: reserve(settings, lease, index)
          })
        )
        toast({ title: t('pinned', { ip: lease.ip }), variant: 'success' })
        router.refresh()
      },
      { key: lease.ip, failed: t('pinFailed') }
    )
  }

  return (
    <DetailTableSection
      title={t('title')}
      count={leases && t('count', { count: leases.length })}
    >
      {leases?.length === 0 ? (
        <p className='p-4 text-sm text-foreground-muted'>{t(network.state === 'active' ? 'none' : 'inactive')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className='hover:bg-transparent'>
              <TableHead className='px-4'>{t('ip')}</TableHead>
              <TableHead className='px-4'>{t('machine')}</TableHead>
              <TableHead className='px-4'>{t('mac')}</TableHead>
              <TableHead className='px-4'>{t('hostname')}</TableHead>
              <TableHead className='px-4'>{t('expires')}</TableHead>
              <TableHead className='px-4 text-right'>
                <span className='sr-only'>{t('actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {leases ? null : <TableRowsSkeleton columns={6} />}
            {leases?.map(lease => {
              const machine = lease.mac ? byMac.get(lease.mac) : undefined
              const index = settings ? rangeOfLease(settings, lease) : -1
              const reserved = settings ? isReserved(settings, lease) : false
              return (
                <TableRow key={`${lease.ip}-${lease.mac ?? lease.clientId}`}>
                  <TableCell className='px-4 py-3'>
                    <span className='inline-flex items-center gap-1.5 font-mono text-sm'>
                      {lease.prefix ? `${lease.ip}/${lease.prefix}` : lease.ip}
                      <CopyButton
                        iconOnly
                        value={lease.ip}
                        label={t('copyIp')}
                      />
                    </span>
                  </TableCell>
                  <TableCell className='px-4 py-3'>
                    {machine ? (
                      <ResourceLink href={virtualMachineHref(machine.hostId, machine.uuid)}>
                        {machine.displayName ?? machine.name}
                      </ResourceLink>
                    ) : null}
                    {machines === undefined ? <Skeleton className='h-5 w-24' /> : null}
                    {machines !== undefined && !machine ? (
                      <span className='text-foreground-muted'>{t('unknownMachine')}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className='px-4 py-3 font-mono text-xs'>{lease.mac ?? '—'}</TableCell>
                  <TableCell className='px-4 py-3'>{lease.hostname ?? '—'}</TableCell>
                  <TableCell className='px-4 py-3'>
                    {reserved ? (
                      <Badge variant='info'>{t('fixed')}</Badge>
                    ) : (
                      <DateTimeValue
                        compact
                        value={lease.expiresAt}
                        emptyLabel={t('never')}
                      />
                    )}
                  </TableCell>
                  <TableCell className='px-4 py-3 text-right'>
                    {index >= 0 && !reserved && lease.mac ? (
                      <MutationButton
                        size='sm'
                        variant='secondary'
                        pending={pendingKey === lease.ip}
                        pendingLabel={t('pinning')}
                        disabled={pending}
                        onClick={() => void pin(lease, index)}
                      >
                        <IconPin className='size-4' />
                        {t('pin')}
                      </MutationButton>
                    ) : null}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </DetailTableSection>
  )
}
