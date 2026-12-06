'use client'

import { useId, type ReactNode } from 'react'
import { IconListCheck } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { DataGridSelectionBar } from '@/shared/ui/data-grid/data-grid-selection-bar'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAppsListContext } from './apps-list-context'
import { AppsSelectionActions } from './apps-selection-actions'
import type { AppsGalleryOwnership } from '../model/apps-gallery-filter'
import type { AppsGalleryStatus } from '@/shared/model/applications/app-gallery-status'
import type { AppsListSortMode } from '@/shared/model/applications/app-sort'

const statusLabels: Record<AppsGalleryStatus, string> = {
  all: 'All statuses',
  running: 'Running',
  stopped: 'Stopped',
  error: 'Needs attention',
  working: 'In progress'
}

const ownershipLabels: Record<AppsGalleryOwnership, string> = {
  all: 'All owners',
  mine: 'Owned by me',
  others: 'Owned by others'
}

const sortLabels: Record<AppsListSortMode, string> = {
  'name-asc': 'Name A–Z',
  'name-desc': 'Name Z–A',
  'running-name': 'Running first'
}

export const GalleryChoices = <Value extends string>({
  label,
  choices,
  value,
  onChange,
  disabled
}: {
  label: string
  choices: Record<Value, string>
  value: Value
  onChange: (value: Value) => void
  disabled: boolean
}) => {
  const labelId = useId()
  return (
    <div className='grid min-w-0 gap-2'>
      <span
        id={labelId}
        className='font-medium'
      >
        {label}
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        className='grid min-w-0 gap-0.5'
      >
        {(Object.keys(choices) as Value[]).map(choice => (
          <RadioOption
            key={choice}
            value={choice}
          >
            {choices[choice]}
          </RadioOption>
        ))}
      </RadioGroup>
    </div>
  )
}

const SelectAppsButton = ({
  isManaging = false,
  disabled,
  onClick
}: {
  isManaging?: boolean
  disabled: boolean
  onClick?: () => void
}) => (
  <Button
    type='button'
    variant='ghost'
    aria-label={isManaging ? 'Done' : `Select ${inventoryLabels.managed.toLowerCase()}`}
    onClick={onClick}
    disabled={disabled}
  >
    {!isManaging && (
      <IconListCheck
        aria-hidden
        className='size-4'
      />
    )}
    {isManaging ? 'Done' : 'Select'}
  </Button>
)

export const AppsGalleryToolbar = ({
  search,
  onSearchChange,
  status,
  onStatusChange,
  ownership,
  onOwnershipChange,
  canSelect = true,
  children,
  loading = false
}: {
  search: string
  onSearchChange: (value: string) => void
  status: AppsGalleryStatus
  onStatusChange: (value: AppsGalleryStatus) => void
  ownership?: AppsGalleryOwnership
  onOwnershipChange: (value: AppsGalleryOwnership) => void
  canSelect?: boolean
  children: ReactNode
  loading?: boolean
}) => {
  const context = useAppsListContext()
  const {
    canStop,
    canDelete,
    exitManageMode,
    isBulkWorking,
    isManaging,
    selectionCount,
    setSortMode,
    sortMode,
    startManaging
  } = context
  return (
    <AppsGalleryWorkspace
      search={search}
      onSearchChange={onSearchChange}
      status={status}
      onStatusChange={onStatusChange}
      ownership={ownership}
      onOwnershipChange={onOwnershipChange}
      sortMode={sortMode}
      onSortChange={setSortMode}
      loading={loading || isBulkWorking}
      selectedCount={selectionCount}
      selectionMode={isManaging}
      bulkActions={<AppsSelectionActions />}
      manageActions={
        canSelect && (isManaging || canStop || canDelete) ? (
          <SelectAppsButton
            isManaging={isManaging}
            onClick={isManaging ? exitManageMode : () => startManaging()}
            disabled={loading || isBulkWorking}
          />
        ) : null
      }
    >
      {children}
    </AppsGalleryWorkspace>
  )
}

export const AppsGalleryWorkspace = ({
  search = '',
  onSearchChange = () => undefined,
  status = 'all',
  onStatusChange = () => undefined,
  ownership,
  onOwnershipChange = () => undefined,
  sortMode = 'name-asc',
  onSortChange = () => undefined,
  loading = false,
  selectedCount = 0,
  selectionMode = false,
  bulkActions,
  manageActions,
  children
}: {
  search?: string
  onSearchChange?: (value: string) => void
  status?: AppsGalleryStatus
  onStatusChange?: (value: AppsGalleryStatus) => void
  ownership?: AppsGalleryOwnership
  onOwnershipChange?: (value: AppsGalleryOwnership) => void
  sortMode?: AppsListSortMode
  onSortChange?: (value: AppsListSortMode) => void
  loading?: boolean
  selectedCount?: number
  selectionMode?: boolean
  bulkActions?: ReactNode
  manageActions?: ReactNode
  children: ReactNode
}) => (
  <DataGridWorkspace
    className='gap-5'
    search={search}
    searchPlaceholder={`Search ${inventoryLabels.managed.toLowerCase()}`}
    onSearchChange={onSearchChange}
    onSearch={onSearchChange}
    disabled={loading}
    toolbarLayout='compact'
    filterButton={{ label: 'Filter & sort', showLabelOnMobile: true }}
    filterTitle={`Filter and sort ${inventoryLabels.managed.toLowerCase()}`}
    filterDescription='Changes apply immediately.'
    onResetFilters={() => {
      onStatusChange('all')
      onOwnershipChange('all')
    }}
    activeFilters={[
      ...(status === 'all'
        ? []
        : [{ id: 'status', label: 'Status', value: statusLabels[status], onRemove: () => onStatusChange('all') }]),
      ...(ownership && ownership !== 'all'
        ? [
            {
              id: 'ownership',
              label: 'Ownership',
              value: ownershipLabels[ownership],
              onRemove: () => onOwnershipChange('all')
            }
          ]
        : [])
    ]}
    filters={
      <>
        <GalleryChoices
          label='Status'
          choices={statusLabels}
          value={status}
          onChange={onStatusChange}
          disabled={loading}
        />
        {ownership !== undefined ? (
          <GalleryChoices
            label='Ownership'
            choices={ownershipLabels}
            value={ownership}
            onChange={onOwnershipChange}
            disabled={loading}
          />
        ) : null}
        <GalleryChoices
          label='Sort by'
          choices={sortLabels}
          value={sortMode}
          onChange={onSortChange}
          disabled={loading}
        />
      </>
    }
  >
    {manageActions !== null && (
      <DataGridSelectionBar
        active={selectionMode}
        count={selectedCount}
        idle={null}
        toggle={manageActions ?? <SelectAppsButton disabled />}
      >
        {bulkActions}
      </DataGridSelectionBar>
    )}
    <div className='@container/gallery min-w-0'>{children}</div>
  </DataGridWorkspace>
)
