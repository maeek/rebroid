'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { RowData } from '@tanstack/react-table'

export const RuntimeInventoryLoadingSection = <TData extends RowData>({
  resource,
  columns
}: {
  resource: RuntimeInventoryResource
  columns: DataGridColumnDef<TData>[]
}) => {
  const t = useTranslations('platform.inventory.search')
  const params = useSearchParams()
  const search = params?.get('q')?.trim() ?? ''

  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      <DataGridWorkspace
        cards={resource}
        search={{
          value: search,
          scope: resource,
          placeholder: t(resource),
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
        filter={{ content: <Skeleton className='h-9 w-full' />, onReset: () => undefined }}
        updating={false}
        disabled
        actions={
          <PlatformResourceScopeFilter
            disabled
            value={params?.get('ownership') === 'managed' ? 'managed' : 'all'}
            onValueChange={() => undefined}
          />
        }
      >
        <DataGrid
          columns={columns}
          data={[]}
          getRowId={() => ''}
          loading={{
            rowCount: 6,
            selectable: true,
            rowMenu: true
          }}
        />
      </DataGridWorkspace>
    </Section>
  )
}
