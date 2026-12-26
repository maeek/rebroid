'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { virtualMachineConnectionsHref } from '@/shared/model/machines/virtual-machine-links'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/**
 * The way out of the form for someone about to add one of their own virtual machines, which get a connection of
 * their own instead. Each row leads to the connections on the machine's Console tab.
 */
export const OwnMachines = ({ machines }: { machines: ConnectableMachine[] }) => {
  const t = useTranslations('remoteDesktops.new.machines')
  // The host only helps to tell machines apart when there is more than one.
  const severalHosts = new Set(machines.map(machine => machine.hostId)).size > 1
  const columns = useMemo<DataGridColumnDef<ConnectableMachine>[]>(() => {
    const host: DataGridColumnDef<ConnectableMachine> = {
      id: 'host',
      accessorFn: machine => machine.hostName,
      header: t('host'),
      size: 224,
      enableSorting: false,
      enableHiding: false,
      meta: { label: t('host'), mobile: 'subtitle' },
      cell: ({ row: { original } }) => <span className='block truncate'>{original.hostName}</span>
    }
    return [
      {
        id: 'name',
        accessorFn: machine => machine.name,
        header: t('name'),
        size: 320,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t('name'), mobile: 'title' },
        cell: ({ row: { original } }) => (
          <span className='min-w-0 whitespace-normal font-medium [overflow-wrap:anywhere]'>{original.name}</span>
        )
      },
      ...(severalHosts ? [host] : []),
      {
        id: 'connections',
        header: t('connections'),
        size: 208,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t('connections'), compactSlot: 'control' },
        cell: ({ row: { original } }) => (
          <Button
            asChild
            size='sm'
            variant='secondary'
          >
            <Link
              href={virtualMachineConnectionsHref(original.hostId, original.uuid)}
              aria-label={t('openNamed', { name: original.name })}
            >
              {t('open')}
            </Link>
          </Button>
        )
      }
    ]
  }, [severalHosts, t])
  return (
    <Section
      surface='plain'
      title={t('title')}
      description={t('description')}
    >
      <DataGrid
        columns={columns}
        data={machines}
        getRowId={machine => `${machine.hostId}/${machine.uuid}`}
      />
    </Section>
  )
}
