'use client'

import { createContext, useContext, useMemo, useState } from 'react'
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { homeOf } from './template-draft'
import type { UserGroupOption } from '@/shared/contracts/auth-user'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

const editHref = ({ id }: Pick<WorkspaceTemplate, 'id'>) => pagePath('/admin/workspaces/[id]', { id })

type OfferSwitch = {
  pendingId: string | null
  savedId: string | null
  onOffer: (template: WorkspaceTemplate, enabled: boolean) => void
}
/** Keeps the columns, and with them the cells, while a switch is on its way. */
const OfferSwitchContext = createContext<OfferSwitch | null>(null)

const OfferCell = ({ row: { original: template } }: DataGridCellContext<WorkspaceTemplate, unknown>) => {
  const t = useTranslations('workspaceTemplates')
  const context = useContext(OfferSwitchContext)
  if (!context) throw new Error('Workspace switches require their grid context.')
  return (
    <div className='flex items-center'>
      <MutationSwitch
        checked={template.enabled}
        pending={context.pendingId === template.id}
        success={context.savedId === template.id}
        // A save replaces every setting, which takes settings that can be read.
        disabled={context.pendingId !== null || !template.management?.settings}
        aria-label={t(template.enabled ? 'withdraw' : 'offer', { name: template.name })}
        onCheckedChange={enabled => context.onOffer(template, enabled)}
      />
    </div>
  )
}

/** Who may start containers from a template, in words. Groups that were deleted are left out. */
const useAccessText = (groups: readonly UserGroupOption[]) => {
  const t = useTranslations('workspaceTemplates.access')
  return useMemo(() => {
    const names = new Map(groups.map(({ id, name }) => [id, name]))
    return ({ management }: WorkspaceTemplate) => {
      if (management?.audience === 'everyone') return t('everyone')
      const known = management?.groupIds.flatMap(id => names.get(id) ?? []) ?? []
      return known.length > 0 ? known.join(', ') : t('nobody')
    }
  }, [groups, t])
}

/** An own image is named by its reference, which only administrators see. */
const imageText = ({ image, management }: WorkspaceTemplate) => management?.imageReference ?? image.name

const containersOf = ({ management }: WorkspaceTemplate) => management?.containers ?? 0

/** Every workspace, offered or not. */
export const TemplatesGrid = ({
  templates,
  groups,
  loading = false,
  offerSwitch,
  onDelete
}: {
  templates: WorkspaceTemplate[]
  groups: readonly UserGroupOption[]
  loading?: boolean
  offerSwitch: OfferSwitch
  onDelete: (template: WorkspaceTemplate) => void
}) => {
  const t = useTranslations('workspaceTemplates')
  const tNavigation = useTranslations('shell.navigation.pages')
  const router = useRouter()
  const accessText = useAccessText(groups)
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')

  const { rows, searchItems, focusRow } = useLocalGridSearch(
    templates,
    search,
    template => ({
      key: template.id,
      title: template.name,
      detail: imageText(template),
      keywords: [template.name, template.description, imageText(template), accessText(template)].join(' ')
    }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )

  const columns = useMemo<DataGridColumnDef<WorkspaceTemplate>[]>(() => {
    return [
      {
        id: 'name',
        accessorFn: template => template.name,
        header: t('columns.name'),
        size: 280,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: 'grid min-h-10 grid-cols-[minmax(0,1fr)] content-center',
          skeleton: { kind: 'text', width: 'w-32' }
        },
        cell: ({ row: { original: template } }) => {
          const unreadable = template.management?.settings === null
          const detail = unreadable ? t('unreadable') : template.description
          return (
            <span className='flex min-w-0 items-center gap-2'>
              <WorkspaceIconTile
                compact
                imageId={template.image.id ?? ''}
              />
              <span className='grid min-w-0'>
                <ResourceLink
                  href={editHref(template)}
                  className='truncate font-medium'
                >
                  {template.name}
                </ResourceLink>
                {detail ? (
                  <span className={cn('truncate text-xs', unreadable ? 'text-warning' : 'text-foreground-muted')}>
                    {detail}
                  </span>
                ) : null}
              </span>
            </span>
          )
        }
      },
      {
        id: 'image',
        accessorFn: imageText,
        header: t('columns.image'),
        size: 200,
        meta: { mobile: 'subtitle', label: t('columns.image'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row: { original } }) => (
          <span
            className='block truncate'
            title={imageText(original)}
          >
            {imageText(original)}
          </span>
        )
      },
      {
        id: 'home',
        accessorFn: template => t(`home.${homeOf(template)}`),
        header: t('columns.home'),
        size: 180,
        meta: { mobile: 'hidden', label: t('columns.home'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => <span className='block truncate'>{t(`home.${homeOf(row.original)}`)}</span>
      },
      {
        id: 'access',
        accessorFn: accessText,
        header: t('columns.access'),
        size: 180,
        meta: { mobile: 'subtitle', label: t('columns.access'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row: { original } }) => (
          <span
            className='block truncate'
            title={accessText(original)}
          >
            {accessText(original)}
          </span>
        )
      },
      {
        id: 'containers',
        accessorFn: containersOf,
        header: t('columns.containers'),
        size: 130,
        meta: { mobile: 'hidden', label: t('columns.containers'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => <span className='tabular-nums'>{containersOf(row.original)}</span>
      },
      {
        id: 'enabled',
        accessorFn: template => (template.enabled ? 0 : 1),
        header: t('columns.enabled'),
        size: 120,
        meta: {
          compactSlot: 'control',
          mobile: 'trailing',
          label: t('columns.enabled'),
          skeleton: { kind: 'text', width: 'w-9' }
        },
        cell: OfferCell
      }
    ]
  }, [accessText, t])

  const sorted = useMemo(() => {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    const valueOf = new Map(
      columns.flatMap(column => ('accessorFn' in column && column.id ? [[column.id, column.accessorFn] as const] : []))
    )
    return rows.toSorted((left, right) => {
      for (const { id, desc } of sorting) {
        const value = valueOf.get(id)
        const result = value ? collator.compare(String(value(left, 0)), String(value(right, 0))) : 0
        if (result !== 0) return desc ? -result : result
      }
      return 0
    })
  }, [columns, rows, sorting])

  return (
    <Section
      surface='plain'
      aria-label={tNavigation('workspaces')}
    >
      <OfferSwitchContext value={offerSwitch}>
        <DataGridWorkspace
          search={{
            value: searchDraft,
            applied: search,
            scope: 'resources',
            placeholder: t('search'),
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
            getRowId={({ id }) => id}
            sorting={sorting}
            onSortingChange={updater =>
              setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
            }
            minWidth='58rem'
            rowActivation={{
              getLabel: ({ name }) => t('edit', { name }),
              onActivate: template => router.push(editHref(template))
            }}
            rowQuickAction={({ original: template }) => (
              <RowActionButton
                label={t('edit', { name: template.name })}
                onClick={() => router.push(editHref(template))}
              >
                <IconPencil aria-hidden />
              </RowActionButton>
            )}
            rowContextMenu={({ original: template }) => (
              <>
                <ContextMenuItem asChild>
                  <Link href={editHref(template)}>
                    <IconPencil className='size-4' />
                    {t('editAction')}
                  </Link>
                </ContextMenuItem>
                <ContextMenuItem
                  className='text-danger focus:text-danger'
                  onSelect={() => onDelete(template)}
                >
                  <IconTrash className='size-4' />
                  {t('deleteAction')}
                </ContextMenuItem>
              </>
            )}
            unfilteredCount={templates.length}
            emptyState={
              <DataGridEmptyState
                artwork='inventory'
                artworkSize='page'
                title={t('empty.title')}
                description={t('empty.description')}
                actions={[
                  {
                    label: t('add'),
                    href: pagePath('/admin/workspaces/new'),
                    icon: <IconPlus aria-hidden />
                  }
                ]}
              />
            }
          />
        </DataGridWorkspace>
      </OfferSwitchContext>
    </Section>
  )
}
