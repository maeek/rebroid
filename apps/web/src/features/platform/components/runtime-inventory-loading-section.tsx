'use client'

import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace, type DataGridSearchScope } from '@/shared/ui/data-grid/data-grid-workspace'
import { PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { RowData } from '@tanstack/react-table'

export const RuntimeInventoryLoadingSection = <TData extends RowData>({
  actionLabels,
  columns,
  searchPlaceholder,
  searchScope
}: {
  actionLabels: string[]
  columns: DataGridColumnDef<TData>[]
  searchPlaceholder: string
  searchScope: DataGridSearchScope
}) => {
  const params = useSearchParams()
  const search = params?.get('q')?.trim() ?? ''

  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      <DataGridWorkspace
        search={{
          value: search,
          scope: searchScope,
          placeholder: searchPlaceholder,
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
        filter={{ content: <Skeleton className='h-9 w-full' />, onReset: () => undefined }}
        selection={
          actionLabels.length > 0
            ? {
                actions: actionLabels.map(label => (
                  <Button
                    key={label}
                    type='button'
                    variant='ghost'
                    disabled
                  >
                    {label}
                  </Button>
                ))
              }
            : undefined
        }
        updating={false}
        disabled
        actions={
          <PlatformResourceScopeFilter
            disabled
            value={params?.get('ownership') === 'all' ? 'all' : 'managed'}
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
            selectable: actionLabels.length > 0,
            rowMenu: true
          }}
        />
      </DataGridWorkspace>
    </Section>
  )
}
