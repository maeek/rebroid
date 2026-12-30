'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import {
  allAreas,
  areaOf,
  featuresOf,
  permissionRule,
  rulesOf,
  type AccessAreaId
} from '@/shared/permissions/access-areas'
import {
  changedPermissions,
  decisionOf,
  effectOf,
  withDecision,
  withLevel,
  type PermissionDecision
} from '@/shared/permissions/access-levels'
import { allPermissionIds, type PermissionId, type PermissionMap } from '@/shared/permissions/permissions'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridAllFilterValue } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { PermissionArea } from './permission-area'
import { PermissionOutcome, PermissionSetting } from './permission-row'
import { usePermissionTexts } from './use-permission-texts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { EffectiveAccess } from '@/shared/permissions/effective-access'

const filters = ['granted', 'denied', 'ineffective', 'data', 'reach'] as const
type PermissionFilter = (typeof filters)[number] | typeof dataGridAllFilterValue

const inOrder = allAreas.flatMap(area => rulesOf(area).map(rule => rule.id))

const permissionsOf = (decisions: EffectiveAccess['decisions']): PermissionMap =>
  Object.fromEntries(Object.entries(decisions).map(([id, decision]) => [id, decision.allowed]))

const allowedOnly = (permissions: PermissionMap): PermissionMap =>
  Object.fromEntries(Object.entries(permissions).filter(([, allowed]) => allowed))

/** `permissions` are those of a group. `decisions` are what the groups of a user come to, and can only be read. */
type PermissionAreasProps = {
  disabled?: boolean
  loading?: boolean
} & (
  | {
      permissions: PermissionMap
      onChange: (permissions: PermissionMap) => void
      /** What is saved, to mark what differs from it. */
      saved?: PermissionMap
      /** Buttons that change all permissions at once. */
      actions?: ReactNode
      decisions?: never
    }
  | { decisions: EffectiveAccess['decisions']; permissions?: never; onChange?: never; saved?: never; actions?: never }
)

/** The permissions of a group or a user by area, each with a level and, once open, every permission in it. */
export const PermissionAreas = ({
  permissions: given,
  onChange,
  saved,
  decisions,
  actions,
  disabled = false,
  loading = false
}: PermissionAreasProps) => {
  const t = useTranslations('settingsUsers.permissionEditor')
  const texts = usePermissionTexts()
  const format = useFormatter()
  const { manifest, isFeatureEnabled } = useFeatureFlags()
  const listRef = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState<PermissionFilter>(dataGridAllFilterValue)
  const [openAreas, setOpenAreas] = useState<ReadonlySet<AccessAreaId>>(new Set())
  const [announcement, setAnnouncement] = useState('')

  const permissions = decisions ? permissionsOf(decisions) : given
  // To a user a denial is the same as a permission that no group grants.
  const levelPermissions = decisions ? allowedOnly(permissions) : permissions
  // While the features cannot be read, nothing is called off.
  const isFeatureOff = (key: FeatureFlagKey) => manifest !== null && !isFeatureEnabled(key)
  const changed = new Set(saved ? changedPermissions(saved, permissions) : [])

  const passes: Record<PermissionFilter, (id: PermissionId) => boolean> = {
    [dataGridAllFilterValue]: () => true,
    granted: id => decisionOf(permissions, id) === 'allow',
    denied: id => decisionOf(permissions, id) === 'deny',
    ineffective: id => effectOf(permissions, id, isFeatureOff) === 'ineffective',
    data: id => permissionRule(id).caution === 'data',
    reach: id => permissionRule(id).caution === 'reach'
  }
  const { rows, focusRow, search } = useLocalGridSearch(
    inOrder.filter(passes[filter]),
    id => ({
      key: id,
      title: texts.fullName(id),
      detail: texts.description(id),
      keywords: `${texts.fullName(id)} ${id} ${texts.description(id)} ${decisions?.[id]?.groupName ?? ''}`
    }),
    { live: true }
  )
  const shown = new Set(rows)
  const filtering = filter !== dataGridAllFilterValue || search.applied.trim() !== ''
  const focusId = focusRow ? inOrder.find(id => id === focusRow.id) : undefined

  const setOpen = (area: AccessAreaId, open: boolean) =>
    setOpenAreas(current => {
      const next = new Set(current)
      if (open) next.add(area)
      else next.delete(area)
      return next
    })

  useValueChange([focusId], () => {
    if (focusId) setOpen(areaOf(focusId), true)
  })
  useEffect(() => {
    if (!focusRow || !focusId) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-permission="${focusId}"]`)
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector<HTMLElement>('[role="switch"]')?.focus({ preventScroll: true })
    focusRow.onComplete?.(Boolean(row))
  }, [focusRow, focusId])

  const decide = (id: PermissionId, decision: PermissionDecision) => {
    const next = withDecision(permissions, id, decision)
    const along = changedPermissions(permissions, next).filter(changedId => changedId !== id)
    setAnnouncement(along.length > 0 ? t('alsoOn', { names: texts.names(along) }) : '')
    onChange?.(next)
  }

  const sourceOf = (ids: readonly PermissionId[]) => {
    const names = new Set(ids.flatMap(id => (decisions?.[id]?.allowed ? [decisions[id].groupName] : [])))
    if (names.size === 0) return undefined
    if (names.size === 1) return t('from', { group: [...names][0] })
    return t('fromMany', { groups: format.list(names) })
  }

  const visibleAreas = allAreas.filter(area => rulesOf(area).some(rule => shown.has(rule.id)))

  return (
    <div className='@container/permissions grid min-w-0 gap-3'>
      <span
        role='status'
        className='sr-only'
      >
        {announcement}
      </span>
      <DataGridWorkspace
        search={{ ...search, locallyByDefault: true, scope: 'permissions', placeholder: t('search') }}
        disabled={loading || disabled}
        scope={
          loading ? null : (
            <p className='text-sm text-foreground-muted'>
              {t('granted', {
                granted: inOrder.filter(passes.granted).length,
                count: allPermissionIds.length
              })}
            </p>
          )
        }
        actions={actions}
        filter={{
          active:
            filter === dataGridAllFilterValue
              ? []
              : [
                  {
                    id: 'show',
                    label: t('filter.label'),
                    value: t(`filter.${filter}`),
                    onRemove: () => setFilter(dataGridAllFilterValue)
                  }
                ],
          onReset: () => setFilter(dataGridAllFilterValue),
          content: (
            <DataGridFilterSelect<PermissionFilter>
              label={t('filter.label')}
              value={filter}
              onChange={setFilter}
              allLabel={t('filter.all')}
              options={filters.map(value => ({ value, label: t(`filter.${value}`) }))}
            />
          )
        }}
      >
        <div
          ref={listRef}
          role='group'
          aria-label={t('list')}
          aria-busy={loading || undefined}
          className={cn(panelSurfaceClassName, 'min-w-0 divide-y divide-surface-border/45 border-0')}
        >
          {visibleAreas.length === 0 ? <DataGridEmptyState /> : null}
          {visibleAreas.map(area => {
            const areaOff = area.feature !== undefined && isFeatureOff(area.feature)
            const ids = rulesOf(area).map(rule => rule.id)
            return (
              <PermissionArea
                key={area.id}
                area={area}
                permissions={levelPermissions}
                shown={shown}
                open={!loading && (filtering || openAreas.has(area.id))}
                onOpenChange={open => setOpen(area.id, open)}
                onLevelChange={
                  onChange
                    ? level => {
                        setAnnouncement('')
                        onChange(withLevel(area, permissions, level))
                      }
                    : undefined
                }
                modified={saved ? ids.some(id => changed.has(id)) : undefined}
                featureOff={areaOff}
                source={sourceOf(ids)}
                disabled={disabled}
                loading={loading}
                renderPermission={rule => {
                  const featuresOff = featuresOf(rule.id).filter(
                    key => isFeatureOff(key) && !(areaOff && key === area.feature)
                  )
                  return decisions ? (
                    <PermissionOutcome
                      key={rule.id}
                      rule={rule}
                      permissions={permissions}
                      effect={effectOf(permissions, rule.id, isFeatureOff)}
                      featuresOff={featuresOff}
                      decision={decisions[rule.id]}
                    />
                  ) : (
                    <PermissionSetting
                      key={rule.id}
                      rule={rule}
                      permissions={permissions}
                      featuresOff={featuresOff}
                      modified={saved ? changed.has(rule.id) : undefined}
                      disabled={disabled}
                      onDecide={decide}
                    />
                  )
                }}
              />
            )
          })}
        </div>
      </DataGridWorkspace>
    </div>
  )
}
