'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import { vmGridPrimaryCell, VmOpenMenuItem, VmRowOpenAction, VmStateStatus } from '../grid/vm-grid-cells'
import { hostConsoleSession, hostStateTone } from './host-model'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const hostHref = (host: VirtualMachineHost) => `/virtual-machines/hosts/${encodeURIComponent(host.id)}`

export const HostsGrid = ({
  hosts,
  machineCounts,
  consoles = {},
  loading = false,
  onAdd
}: {
  hosts: VirtualMachineHost[]
  /** Machines per host id, known once the live stream has read the host. */
  machineCounts: ReadonlyMap<string, number>
  /** The console channel state per host id, from the diagnostics. */
  consoles?: HostConsoleStates
  loading?: boolean
  onAdd: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const states = useTranslations('virtualMachines.hostState')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')

  const columns = useMemo<DataGridColumnDef<VirtualMachineHost>[]>(
    () => [
      {
        id: 'name',
        accessorFn: host => host.name,
        header: t('columns.name'),
        size: 220,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'stacked' }
        },
        cell: ({ row }) => (
          <div className='grid min-w-0 content-center'>
            <ResourceLink
              href={hostHref(row.original)}
              className='block truncate font-medium'
            >
              {row.original.name}
            </ResourceLink>
            {row.original.remote ? (
              <span className='truncate text-xs text-foreground-muted'>
                {`${row.original.remote.username}@${row.original.remote.address}:${row.original.remote.port}`}
              </span>
            ) : null}
          </div>
        )
      },
      {
        id: 'kind',
        accessorFn: host => host.kind,
        header: t('columns.kind'),
        size: 90,
        meta: { mobile: 'subtitle', label: t('columns.kind'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => <span className='text-sm'>{t(`kind.${row.original.kind}`)}</span>
      },
      {
        id: 'state',
        accessorFn: host => states(host.state.state),
        header: t('columns.state'),
        size: 180,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: t('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <div className='grid min-w-0 gap-0.5'>
            <VmStateStatus
              tone={hostStateTone(row.original.state.state)}
              label={states(row.original.state.state)}
            />
            {row.original.state.since ? (
              <DataGridTime
                value={row.original.state.since}
                className='text-xs'
              />
            ) : null}
          </div>
        )
      },
      {
        id: 'libvirt',
        accessorFn: host => host.state.info?.libvirtVersion ?? '',
        header: t('columns.libvirt'),
        size: 100,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.libvirt'),
          skeleton: { kind: 'text', width: 'w-14' }
        },
        cell: ({ row }) => row.original.state.info?.libvirtVersion ?? <DataGridEmpty />
      },
      {
        id: 'qemu',
        accessorFn: host => host.state.info?.qemuVersion ?? '',
        header: t('columns.qemu'),
        size: 100,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.qemu'),
          skeleton: { kind: 'text', width: 'w-14' }
        },
        cell: ({ row }) => row.original.state.info?.qemuVersion ?? <DataGridEmpty />
      },
      {
        id: 'kvm',
        accessorFn: host => host.state.info?.kvm,
        header: t('columns.kvm'),
        size: 90,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.kvm'),
          skeleton: { kind: 'text', width: 'w-8' }
        },
        cell: ({ row }) => {
          const { info } = row.original.state
          return info ? t(info.kvm ? 'kvm.yes' : 'kvm.no') : <DataGridEmpty />
        }
      },
      {
        id: 'machines',
        accessorFn: host => machineCounts.get(host.id) ?? -1,
        header: t('columns.machines'),
        size: 110,
        meta: {
          kind: 'number',
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.machines'),
          skeleton: { kind: 'text', width: 'w-8' }
        },
        cell: ({ row }) => {
          const count = machineCounts.get(row.original.id)
          return count === undefined ? <DataGridEmpty /> : count
        }
      },
      {
        id: 'console',
        accessorFn: host => hostConsoleSession(consoles[host.id]),
        header: t('columns.console'),
        size: 180,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.console'),
          skeleton: { kind: 'stacked' }
        },
        cell: ({ row }) => {
          const status = consoles[row.original.id]
          return (
            <div className='grid min-w-0'>
              <span className='text-sm'>{t(`console.${hostConsoleSession(status)}`)}</span>
              {status?.failure ? (
                <span
                  className='truncate text-xs text-foreground-muted'
                  title={t(`console.failure.${status.failure.reason}`)}
                >
                  {t(`console.failure.${status.failure.reason}`)}
                </span>
              ) : null}
            </div>
          )
        }
      }
    ],
    [consoles, machineCounts, states, t]
  )

  const { rows, searchItems } = useLocalGridSearch(hosts, search, host => ({
    key: host.id,
    title: host.name,
    detail: host.remote?.address ?? t('kind.local'),
    keywords: `${host.name} ${host.id} ${host.remote?.address ?? ''} ${host.remote?.username ?? ''}`,
    href: hostHref(host)
  }))

  return (
    <Section
      surface='plain'
      aria-label={t('gridLabel')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'hosts',
          placeholder: t('search'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading}
      >
        <DataGrid
          columns={columns}
          data={rows}
          virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search }}
          getRowId={host => host.id}
          minWidth='58rem'
          loading={loading ? { rowCount: 3 } : false}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={t('emptyTitle')}
              description={t('emptyDescription')}
              actions={[{ label: t('add'), onClick: onAdd }]}
            />
          }
          rowQuickAction={({ original: host }) => (
            <VmRowOpenAction
              label={t('open', { name: host.name })}
              href={hostHref(host)}
            />
          )}
          rowContextMenu={({ original: host }) => (
            <VmOpenMenuItem
              label={t('open', { name: host.name })}
              href={hostHref(host)}
            />
          )}
        />
      </DataGridWorkspace>
    </Section>
  )
}
