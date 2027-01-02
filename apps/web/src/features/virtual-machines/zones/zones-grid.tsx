'use client'

import { IconPencil } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import {
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { HostName } from '@/shared/ui/host-name'
import { MachineContextMenuItems } from '@/shared/ui/machine-actions/machine-action-menus'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import type { ZoneActions } from './use-zone-actions'
import type { Zone, ZoneDirectory } from '@/shared/contracts/zones'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const zoneHref = ({ id }: Zone) => pagePath('/admin/hosts/zones/[zoneId]', { zoneId: id })

const empty: ZoneDirectory = { zones: [], hosts: [], people: [], groups: [] }

export const ZonesGrid = ({
  directory,
  actions
}: {
  /** Missing before the server has answered. */
  directory?: ZoneDirectory
  actions: ZoneActions
}) => {
  const t = useTranslations('zones')
  const details = useGridDetails()
  const { zones, hosts, people, groups } = directory ?? empty
  const hostsOf = (zone: Zone) => hosts.filter(({ id }) => zone.hostIds.includes(id))
  /** Groups first, as they usually are most of a zone. */
  const membersOf = ({ userIds, groupIds }: Zone) => [
    ...groups.filter(({ id }) => groupIds.includes(id)).map(({ id, name }) => ({ key: id, label: name })),
    ...people.filter(({ id }) => userIds.includes(id)).map(({ id, name }) => ({ key: id, label: name }))
  ]
  const { rows, search } = useAddressGridSearch(zones, zone => ({
    key: zone.id,
    title: zone.name,
    detail: hostsOf(zone)
      .map(({ name }) => name)
      .join(', '),
    href: zoneHref(zone)
  }))

  const columns: DataGridColumnDef<Zone>[] = [
    {
      id: 'name',
      accessorFn: zone => zone.name,
      header: t('columns.zone'),
      size: 260,
      enableHiding: false,
      meta: { compactSlot: 'title', skeleton: { kind: 'text', tile: true } },
      cell: ({ row }) => (
        <ResourceNameCell
          type='zone'
          name={row.original.name}
          href={zoneHref(row.original)}
        />
      )
    },
    {
      id: 'state',
      accessorFn: zone => t(zone.enabled ? 'state.enabled' : 'state.disabled'),
      header: t('columns.state'),
      size: 130,
      meta: { kind: 'status', grow: false, compactSlot: 'status', skeleton: { kind: 'badge' } },
      cell: ({ row }) => (
        <DataGridStatus tone={row.original.enabled ? 'success' : 'neutral'}>
          {t(row.original.enabled ? 'state.enabled' : 'state.disabled')}
        </DataGridStatus>
      )
    },
    {
      id: 'agents',
      accessorFn: zone => zone.hostIds.length,
      header: t('columns.agents'),
      size: 320,
      meta: { compactSlot: 'details', details: false, skeleton: { kind: 'text' } },
      cell: ({ row }) => (
        <DataGridTags
          items={hostsOf(row.original).map(({ id, name }) => ({
            key: id,
            label: name,
            node: (
              <HostName
                hostId={id}
                name={name}
              />
            )
          }))}
        />
      )
    },
    {
      id: 'people',
      accessorFn: zone => (zone.everyone ? Number.MAX_SAFE_INTEGER : zone.groupIds.length + zone.userIds.length),
      header: t('columns.people'),
      size: 320,
      meta: { compactSlot: 'details', details: false, skeleton: { kind: 'text' } },
      cell: ({ row }) =>
        row.original.everyone ? <span>{t('everyone')}</span> : <DataGridTags items={membersOf(row.original)} />
    }
  ]

  return (
    <Section
      surface='plain'
      aria-label={t('title')}
    >
      <DataGridWorkspace search={{ ...search, scope: 'zones', placeholder: t('search') }}>
        <DataGrid
          loading={directory ? false : { rowCount: 2 }}
          columns={columns}
          data={rows}
          virtualized={{ fillPage: true, label: t('title'), resetKey: search.applied }}
          getRowId={zone => zone.id}
          rowDetails={{
            state: details,
            getLabel: zone => zone.name,
            getHref: zoneHref,
            render: zone => (
              <>
                <DataGridDetailsSection title={t('columns.agents')}>
                  {zone.hostIds.length === 0 ? (
                    <p className='text-sm text-foreground-muted'>{t('noAgents')}</p>
                  ) : (
                    <DataGridDetailsList items={hostsOf(zone)}>
                      {({ id, name }) => (
                        <DataGridDetailsItem key={id}>
                          <HostName
                            linked
                            hostId={id}
                            name={name}
                          />
                        </DataGridDetailsItem>
                      )}
                    </DataGridDetailsList>
                  )}
                </DataGridDetailsSection>
                <DataGridDetailsSection title={t('columns.people')}>
                  {zone.everyone || membersOf(zone).length === 0 ? (
                    <p className='text-sm text-foreground-muted'>{t(zone.everyone ? 'everyone' : 'nobody')}</p>
                  ) : (
                    <DataGridDetailsList items={membersOf(zone)}>
                      {({ key, label }) => <DataGridDetailsItem key={key}>{label}</DataGridDetailsItem>}
                    </DataGridDetailsList>
                  )}
                </DataGridDetailsSection>
              </>
            )
          }}
          minWidth='48rem'
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={t('noneFound')}
            />
          }
          rowContextMenu={({ original: zone }) => (
            <MachineContextMenuItems
              groups={[
                {
                  id: 'open',
                  actions: [{ id: 'open', label: t('actions.open'), icon: IconPencil, href: zoneHref(zone) }]
                },
                ...actions.groupsFor(zone)
              ]}
            />
          )}
        />
      </DataGridWorkspace>
    </Section>
  )
}
