'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { BadgeTone } from '@/components/ui/badge'
import type { DockerHost } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const stateTones: Record<DockerHost['state'], BadgeTone> = {
  connected: 'success',
  connecting: 'neutral',
  unreachable: 'danger',
  unsupported: 'warning'
}

/** The Docker hosts and their states, Rebroid's own first. */
export const DockerHostsSection = ({ hosts }: { hosts: DockerHost[] }) => {
  const t = useTranslations('platform.hosts.list')
  const { isFeatureEnabled } = useFeatureFlags()
  const hasHostPages = isFeatureEnabled('feature.virtual-machines')
  const columns = useMemo<DataGridColumnDef<DockerHost>[]>(
    () => [
      {
        id: 'name',
        accessorFn: host => host.name,
        header: t('columns.name'),
        size: 256,
        enableSorting: false,
        meta: { label: t('columns.name'), mobile: 'title' },
        cell: ({ row: { original: host } }) =>
          hasHostPages && !host.isLocal ? (
            <ResourceLink
              href={pagePath('/admin/virtual-machines/hosts/[hostId]', { hostId: host.id })}
              className='min-w-0 whitespace-normal break-words font-medium'
            >
              {host.name}
            </ResourceLink>
          ) : (
            <span className='min-w-0 whitespace-normal break-words font-medium'>{host.name}</span>
          )
      },
      {
        id: 'state',
        accessorFn: host => host.state,
        header: t('columns.state'),
        size: 160,
        enableSorting: false,
        meta: { label: t('columns.state'), mobile: 'trailing', kind: 'status' },
        cell: ({ row: { original: host } }) => (
          <DataGridStatus
            tone={stateTones[host.state]}
            pulse={host.state === 'connecting'}
            title={host.reason ?? undefined}
          >
            {t(`state.${host.state}`)}
          </DataGridStatus>
        )
      },
      {
        id: 'version',
        accessorFn: host => host.engine?.serverVersion ?? '',
        header: t('columns.version'),
        size: 160,
        enableSorting: false,
        meta: { label: t('columns.version'), mobile: 'subtitle', showCompactLabel: true },
        cell: ({ row: { original: host } }) =>
          host.engine?.serverVersion ? (
            <span className='text-sm text-foreground-muted'>{host.engine.serverVersion}</span>
          ) : (
            <DataGridEmpty />
          )
      },
      {
        id: 'operatingSystem',
        accessorFn: host => host.engine?.operatingSystem ?? '',
        header: t('columns.operatingSystem'),
        size: 256,
        enableSorting: false,
        meta: { label: t('columns.operatingSystem'), mobile: 'subtitle', showCompactLabel: true },
        cell: ({ row: { original: host } }) =>
          host.engine?.operatingSystem ? (
            <span className='text-sm text-foreground-muted'>{host.engine.operatingSystem}</span>
          ) : (
            <DataGridEmpty />
          )
      }
    ],
    [hasHostPages, t]
  )

  return (
    <Section
      surface='plain'
      title={t('title')}
    >
      <DataGrid
        columns={columns}
        data={hosts}
        getRowId={host => host.id}
      />
    </Section>
  )
}
