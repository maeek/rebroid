'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { virtualMachineConnectionsHref } from '@/shared/model/machines/virtual-machine-links'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/**
 * The account's virtual machines, which get a connection of their own instead. Each name leads to the connections on
 * the machine's Console tab.
 */
export const OwnMachines = ({ machines }: { machines: ConnectableMachine[] }) => {
  const t = useTranslations('remoteDesktops.new.machines')
  const columns = useMemo<DataGridColumnDef<ConnectableMachine>[]>(
    () => [
      {
        id: 'name',
        accessorFn: machine => machine.name,
        header: t('name'),
        size: 320,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t('name'), mobile: 'title' },
        cell: ({ row: { original } }) => (
          <ResourceLink
            href={virtualMachineConnectionsHref(original.hostId, original.uuid)}
            className='min-w-0 whitespace-normal break-words font-medium'
          >
            {original.name}
          </ResourceLink>
        )
      },
      {
        id: 'host',
        accessorFn: machine => machine.hostName,
        header: t('host'),
        size: 224,
        enableSorting: false,
        meta: { label: t('host'), mobile: 'subtitle' },
        cell: ({ row: { original } }) => <span className='block truncate'>{original.hostName}</span>
      }
    ],
    [t]
  )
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
