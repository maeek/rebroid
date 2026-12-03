'use client'

import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import type { ColumnDef } from '@tanstack/react-table'

export const RuntimeInventoryLoadingSection = <TData,>({
  actionLabels,
  columns,
  searchPlaceholder
}: {
  actionLabels: string[]
  columns: ColumnDef<TData>[]
  searchPlaceholder: string
}) => {
  const search = useSearchParams()?.get('q')?.trim() ?? ''

  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      <DataGridWorkspace
        updating={false}
        columnsInToolbar
        disabled
        search={search}
        searchPlaceholder={searchPlaceholder}
        onSearchChange={() => undefined}
        onSearch={() => undefined}
        filters={
          <PlatformResourceScopeFilter
            value='managed'
            onValueChange={() => undefined}
          />
        }
        onResetFilters={() => undefined}
        bulkActions={actionLabels.map(label => (
          <Button
            key={label}
            type='button'
            variant='ghost'
            disabled
          >
            {label}
          </Button>
        ))}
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
