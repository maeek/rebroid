'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { permissionCategories, permissionDefinitions, type PermissionMap } from '@/shared/permissions/permissions'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import {
  PermissionEditorContext,
  PermissionIdentityCell,
  PermissionEffectiveCell,
  PermissionSettingCell
} from './permission-cells'
import type { EffectiveAccess } from '@/shared/permissions/effective-access'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export const PermissionEditor = ({
  permissions = {},
  onChange,
  decisions = {},
  disabled = false,
  loading = false
}: {
  permissions?: PermissionMap
  onChange?: (permissions: PermissionMap) => void
  decisions?: EffectiveAccess['decisions']
  disabled?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsUsers')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const getPermissionCategory = (permission: (typeof permissionDefinitions)[number]) =>
    t(`permissionCategory.${permission.category}`)
  const permissionName = (permission: (typeof permissionDefinitions)[number]) => t(`permission.${permission.id}.name`)
  const permissionDescription = (permission: (typeof permissionDefinitions)[number]) =>
    t(`permission.${permission.id}.description`)
  const editable = onChange !== undefined
  const grantedCount = permissionDefinitions.filter(permission =>
    editable ? permissions[permission.id] === true : decisions[permission.id]?.allowed
  ).length
  const scopedPermissions = permissionDefinitions.filter(
    permission => category === 'all' || permission.category === category
  )
  const {
    rows: visible,
    searchItems,
    focusRow
  } = useLocalGridSearch(
    scopedPermissions,
    search,
    permission => ({
      key: permission.id,
      title: permissionName(permission),
      detail: getPermissionCategory(permission) + ' · ' + permissionDescription(permission),
      keywords: `${permissionName(permission)} ${permission.id} ${permissionDescription(permission)} ${getPermissionCategory(permission)} ${decisions[permission.id]?.groupName ?? ''}`
    }),
    () => setSearch('')
  )

  const columns = useMemo<DataGridColumnDef<(typeof permissionDefinitions)[number]>[]>(
    () => [
      {
        id: 'permission',
        header: t('permissionEditor.permission'),
        size: 520,
        minSize: 260,
        enableSorting: false,
        enableHiding: false,
        meta: { compactSlot: 'title', cellContentClassName: 'lg:ps-3', skeleton: { kind: 'stacked' } },
        cell: PermissionIdentityCell
      },
      ...(!editable
        ? [
            {
              id: 'effective',
              header: t('permissionEditor.effective'),
              size: 220,
              minSize: 160,
              enableSorting: false,
              enableHiding: false,
              meta: {
                label: t('permissionEditor.effective'),
                compactSlot: 'details' as const,
                skeleton: { kind: 'stacked' as const }
              },
              cell: PermissionEffectiveCell
            }
          ]
        : []),
      ...(editable
        ? [
            {
              id: 'setting',
              header: t('permissionEditor.setting'),
              size: 200,
              minSize: 180,
              enableResizing: false,
              enableSorting: false,
              enableHiding: false,
              meta: {
                label: t('permissionEditor.setting'),
                compactSlot: 'details' as const,
                skeleton: { kind: 'text' as const }
              },
              cell: PermissionSettingCell
            }
          ]
        : [])
    ],
    [editable, t]
  )
  return (
    <PermissionEditorContext.Provider value={{ permissions, decisions, disabled, onChange }}>
      <div
        className='@container/permissions grid min-w-0 gap-4'
        data-permission-editor=''
      >
        <div className='flex flex-wrap items-center justify-between gap-2 text-sm'>
          <p
            className='text-foreground-muted'
            aria-live='polite'
          >
            {loading ? (
              <Skeleton
                as='span'
                className='block h-5 w-64 max-w-full'
              />
            ) : (
              t('permissionEditor.grantedCount', { granted: grantedCount, count: permissionDefinitions.length })
            )}
          </p>
        </div>
        <DataGridWorkspace
          search={{
            value: search,
            locallyByDefault: true,
            scope: 'permissions',
            placeholder: t('permissionEditor.search'),
            items: searchItems,
            onChange: setSearch,
            onSubmit: () => undefined
          }}
          disabled={loading || disabled}
          actions={
            <DataGridFilterSelect
              label={t('permissionEditor.category')}
              className='w-52 max-w-full'
              value={category}
              disabled={loading || disabled}
              onChange={setCategory}
              allLabel={t('permissionEditor.allCategories')}
              options={Object.keys(permissionCategories).map(id => ({
                value: id,
                label: t(`permissionCategory.${id as keyof typeof permissionCategories}`)
              }))}
            />
          }
        >
          <DataGrid
            columns={columns}
            data={visible}
            totalItems={visible.length}
            pageIndex={0}
            pageSize={permissionDefinitions.length}
            focusRow={focusRow}
            getRowId={permission => permission.id}
            getRowGroupLabel={getPermissionCategory}
            loading={loading}
            emptyState={
              <DataGridEmptyState
                artwork='search'
                title={t('permissionEditor.empty')}
                filtered={Boolean(search.trim()) || category !== 'all'}
                onReset={category !== 'all' ? () => setCategory('all') : undefined}
              />
            }
          />
        </DataGridWorkspace>
        {editable ? <p className='text-xs text-foreground-muted'>{t('permissionEditor.applyOnSave')}</p> : null}
      </div>
    </PermissionEditorContext.Provider>
  )
}
