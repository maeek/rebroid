'use client'

import { useMemo, useState } from 'react'
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { ResourceLink } from '@/shared/ui/resource-link'
import { sortInventory } from '../admin/inventory-model'
import { vmGridPrimaryCell, VmStateStatus } from '../grid/vm-grid-cells'
import { CreateFromTemplateDialog, useTemplateSpec } from './template-gallery'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

const templateEditHref = (template: Pick<VirtualMachineTemplate, 'id'>) =>
  pagePath('/admin/virtual-machines/templates/[id]', { id: template.id })

const usedUp = (template: VirtualMachineTemplate) =>
  template.maxPerUser !== null && template.ownedByCaller >= template.maxPerUser

/**
 * Every template the account may see. Administrators edit and delete from here; everyone who may create machines
 * makes one from a row.
 */
export const TemplatesGrid = ({
  templates,
  mode,
  mayStart = false,
  hostNames = {},
  loading = false,
  onDelete
}: {
  templates: VirtualMachineTemplate[]
  /** `manage` for administrators, `browse` for the registry. */
  mode: 'manage' | 'browse'
  /** Whether the account may start the machine it creates. Administrators always may. */
  mayStart?: boolean
  hostNames?: Record<string, string>
  loading?: boolean
  onDelete?: (template: VirtualMachineTemplate) => void
}) => {
  const t = useTranslations('virtualMachines.templates')
  const tPresets = useTranslations('virtualMachines.provisioning.presets')
  const router = useRouter()
  const spec = useTemplateSpec()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState<VirtualMachineTemplate | null>(null)
  const manage = mode === 'manage'
  const hostName = (template: VirtualMachineTemplate) => hostNames[template.hostId] ?? ''

  const { rows, searchItems, focusRow } = useLocalGridSearch(
    templates,
    search,
    template => ({
      key: template.id,
      title: template.name,
      detail: tPresets(template.summary.osPreset),
      keywords: [template.name, template.description, tPresets(template.summary.osPreset), hostName(template)].join(' ')
    }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )
  const sorted = useMemo(
    () =>
      sortInventory(
        rows,
        sorting,
        (template, id) => {
          if (id === 'system') return tPresets(template.summary.osPreset)
          if (id === 'host') return hostNames[template.hostId] ?? ''
          if (id === 'state') return template.enabled ? 'a' : 'b'
          return template.name
        },
        new Set(['hardware', 'limit']),
        (template, id) =>
          id === 'limit' ? (template.maxPerUser ?? Number.MAX_SAFE_INTEGER) : template.summary.memoryMib
      ),
    [rows, sorting, tPresets, hostNames]
  )

  const createBlocked = (template: VirtualMachineTemplate) => {
    if (!template.enabled) return t('hiddenReason')
    return usedUp(template) ? t('limitReached') : null
  }

  const open = (template: VirtualMachineTemplate) => {
    if (manage) router.push(templateEditHref(template))
    else if (!usedUp(template)) setCreating(template)
  }

  const columns = useMemo<DataGridColumnDef<VirtualMachineTemplate>[]>(() => {
    const list: DataGridColumnDef<VirtualMachineTemplate>[] = [
      {
        id: 'name',
        accessorFn: template => template.name,
        header: t('columns.name'),
        size: 220,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'text', width: 'w-32' }
        },
        cell: ({ row }) => (
          <span className='flex min-w-0 items-center gap-2'>
            <MachineIconTile
              compact
              icon={machineIconFor(row.original.summary.osPreset)}
              name={row.original.name}
            />
            <span className='grid min-w-0'>
              {manage ? (
                <ResourceLink
                  href={templateEditHref(row.original)}
                  className='truncate font-medium'
                >
                  {row.original.name}
                </ResourceLink>
              ) : (
                <span className='truncate font-medium'>{row.original.name}</span>
              )}
              {row.original.description ? (
                <span className='truncate text-xs text-foreground-muted'>{row.original.description}</span>
              ) : null}
            </span>
          </span>
        )
      },
      {
        id: 'system',
        accessorFn: template => tPresets(template.summary.osPreset),
        header: t('columns.system'),
        size: 120,
        meta: { mobile: 'subtitle', label: t('columns.system'), skeleton: { kind: 'text', width: 'w-16' } },
        cell: ({ row }) => <span className='truncate'>{tPresets(row.original.summary.osPreset)}</span>
      },
      {
        id: 'hardware',
        accessorFn: template => template.summary.memoryMib,
        header: t('columns.hardware'),
        size: 240,
        meta: { mobile: 'subtitle', label: t('columns.hardware'), skeleton: { kind: 'text', width: 'w-40' } },
        cell: ({ row }) => <span className='truncate text-foreground-muted'>{spec(row.original)}</span>
      }
    ]
    if (manage) {
      list.push({
        id: 'host',
        accessorFn: template => hostNames[template.hostId] ?? '',
        header: t('columns.host'),
        size: 110,
        meta: { mobile: 'hidden', label: t('columns.host'), skeleton: { kind: 'text', width: 'w-16' } },
        cell: ({ row }) => <span className='truncate'>{hostNames[row.original.hostId] ?? row.original.hostId}</span>
      })
    }
    list.push(
      {
        id: 'limit',
        accessorFn: template => template.maxPerUser ?? Number.MAX_SAFE_INTEGER,
        header: t(manage ? 'columns.limit' : 'columns.yours'),
        size: 130,
        meta: {
          mobile: 'hidden',
          label: t(manage ? 'columns.limit' : 'columns.yours'),
          skeleton: { kind: 'text', width: 'w-16' }
        },
        cell: ({ row }) => {
          const { maxPerUser, ownedByCaller } = row.original
          if (manage) return maxPerUser === null ? t('unlimited') : t('limit', { count: maxPerUser })
          return maxPerUser === null
            ? t('ownedUnlimited', { used: String(ownedByCaller) })
            : t('owned', { used: String(ownedByCaller), limit: String(maxPerUser) })
        }
      },
      {
        id: 'state',
        accessorFn: template => (template.enabled ? 'a' : 'b'),
        header: t('columns.state'),
        size: 110,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: t('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => {
          if (!manage && usedUp(row.original)) {
            return (
              <VmStateStatus
                tone='warning'
                label={t('limitReached')}
              />
            )
          }
          return (
            <VmStateStatus
              tone={row.original.enabled ? 'success' : 'muted'}
              label={row.original.enabled ? t('enabled') : t('disabled')}
            />
          )
        }
      }
    )
    return list
  }, [manage, hostNames, spec, t, tPresets])

  return (
    <Section
      surface='plain'
      aria-label={t('title')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'resources',
          placeholder: t('searchPlaceholder'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={template => template.id}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='56rem'
          rowActivation={{
            getLabel: template =>
              manage ? t('editTemplate', { name: template.name }) : t('createFrom', { name: template.name }),
            onActivate: open
          }}
          rowQuickAction={({ original: template }) =>
            manage ? (
              <RowActionButton
                label={t('editTemplate', { name: template.name })}
                onClick={() => open(template)}
              >
                <IconPencil aria-hidden />
              </RowActionButton>
            ) : (
              <RowActionButton
                label={t('createFrom', { name: template.name })}
                disabled={usedUp(template)}
                onClick={() => open(template)}
              >
                <IconPlus aria-hidden />
              </RowActionButton>
            )
          }
          // Someone who only creates machines has one thing to do with a row, already its button: no menu repeats it.
          rowContextMenu={
            manage
              ? ({ original: template }) => (
                  <>
                    <ContextMenuItem asChild>
                      <Link href={templateEditHref(template)}>
                        <IconPencil className='size-4' />
                        {t('editAction')}
                      </Link>
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabledReason={createBlocked(template)}
                      onSelect={() => setCreating(template)}
                    >
                      <IconPlus className='size-4' />
                      {t('createMachine')}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant='danger'
                      onSelect={() => onDelete?.(template)}
                    >
                      <IconTrash className='size-4' />
                      {t('deleteAction')}
                    </ContextMenuItem>
                  </>
                )
              : undefined
          }
          unfilteredCount={templates.length}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={manage ? t('empty') : t('browseEmpty')}
              description={manage ? t('emptyDescription') : t('browseEmptyDescription')}
            />
          }
        />
      </DataGridWorkspace>
      <CreateFromTemplateDialog
        template={creating}
        mayStart={manage || mayStart}
        onOpenChange={next => {
          if (!next) setCreating(null)
        }}
      />
    </Section>
  )
}
