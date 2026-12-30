import { useId, type ReactNode } from 'react'
import { IconDevicesPc, IconKey } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { DisclosureChevron, disclosureTriggerClassName } from '@/components/ui/disclosure'
import { Hint } from '@/components/ui/hint'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { levelIn, levelsOf, type AccessLevel } from '@/shared/permissions/access-levels'
import { PermissionStrip } from './permission-strip'
import { usePermissionTexts } from './use-permission-texts'
import type { NavigationIcon } from '@/shared/navigation/area'
import type { AccessArea, AccessAreaId, PermissionRule } from '@/shared/permissions/access-areas'
import type { PermissionId, PermissionMap } from '@/shared/permissions/permissions'

const areaIcons: Record<AccessAreaId, NavigationIcon> = {
  android: resourceIcons.androidDevice,
  apks: resourceIcons.apk,
  workflows: resourceIcons.workflow,
  'virtual-machines': resourceIcons.virtualMachine,
  containers: resourceIcons.workspace,
  'remote-desktops': IconDevicesPc,
  'api-tokens': IconKey
}

/** One area: what it comes to, its level, and its permissions once it is open. */
export const PermissionArea = ({
  area,
  permissions,
  shown,
  open,
  onOpenChange,
  onLevelChange,
  modified,
  featureOff,
  source,
  disabled,
  loading,
  renderPermission
}: {
  area: AccessArea
  permissions: PermissionMap
  /** The permissions that the filters leave. */
  shown: ReadonlySet<PermissionId>
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Left out where the level can only be read. */
  onLevelChange?: (level: AccessLevel) => void
  modified?: boolean
  /** The feature of the area is off, so none of it counts now. */
  featureOff: boolean
  /** Which groups it comes from. */
  source?: string
  disabled: boolean
  loading: boolean
  renderPermission: (rule: PermissionRule) => ReactNode
}) => {
  const t = useTranslations('settingsUsers')
  const texts = usePermissionTexts()
  const contentId = useId()
  const Icon = areaIcons[area.id]
  const name = t(`permissionArea.${area.id}.name`)
  const options = levelsOf(area).map(level => ({ value: level, label: t(`permissionEditor.level.${level}`) }))
  const level = levelIn(area, permissions)
  let control = <span className='text-sm font-medium'>{texts.level(area, permissions)}</span>
  if (onLevelChange) {
    control = (
      <SegmentedControl<AccessLevel | 'custom'>
        size='sm'
        aria-label={t('permissionEditor.level.label', { area: name })}
        value={level}
        options={options}
        disabled={disabled}
        onValueChange={next => {
          if (next !== 'custom') onLevelChange(next)
        }}
      />
    )
  }
  if (loading) {
    control = onLevelChange ? <SegmentedControlPlaceholder options={options} /> : <Skeleton className='h-5 w-20' />
  }
  return (
    <section
      aria-label={name}
      data-area={area.id}
      className='min-w-0'
    >
      <div className='grid items-center gap-x-6 gap-y-3 px-6 py-3.5 @max-[40rem]/permissions:px-4 @min-[40rem]/permissions:grid-cols-[minmax(0,1fr)_auto]'>
        <h3 className='min-w-0'>
          <button
            type='button'
            disabled={loading}
            aria-expanded={open}
            aria-controls={open ? contentId : undefined}
            className={cn(
              'touch-control flex w-full min-w-0 items-center gap-3 rounded-control text-start',
              disclosureTriggerClassName
            )}
            onClick={() => onOpenChange(!open)}
          >
            <DisclosureChevron
              open={open}
              direction='right'
              className='size-4 text-foreground-muted'
            />
            <Icon className='size-5 shrink-0 text-foreground-muted' />
            <span className='grid min-w-0 gap-0.5'>
              <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium touch:text-base'>
                <DraftFieldLabel modified={modified}>{name}</DraftFieldLabel>
                {featureOff ? <Badge>{t('permissionEditor.featureOff')}</Badge> : null}
              </span>
              {loading ? (
                <Skeleton
                  as='span'
                  className='h-4 w-56 max-w-full'
                />
              ) : (
                <span className='text-xs/5 text-foreground-muted touch:text-sm/5'>
                  {texts.summary(area, permissions)}
                  {source ? ` · ${source}` : null}
                </span>
              )}
            </span>
          </button>
        </h3>
        <div className='flex min-w-0 items-center gap-5 @max-[40rem]/permissions:ps-7'>
          <PermissionStrip
            areas={[area]}
            permissions={permissions}
            className='w-38 @max-[58rem]/permissions:hidden'
          />
          <div className='flex min-w-0 @min-[40rem]/permissions:min-w-64 @min-[40rem]/permissions:justify-end'>
            {control}
          </div>
        </div>
      </div>
      {open ? (
        <div
          id={contentId}
          className='grid min-w-0 gap-4 px-6 pb-5 @max-[40rem]/permissions:px-4 @min-[40rem]/permissions:ps-21'
        >
          {featureOff && area.feature ? (
            <Hint
              actions={
                <Link
                  href={pagePath('/admin/system/features')}
                  className='touch-control font-medium text-foreground underline underline-offset-2'
                >
                  {t('permissionEditor.openFeatures')}
                </Link>
              }
            >
              {t('permissionEditor.featureOffHint', { features: texts.features([area.feature]) })}
            </Hint>
          ) : null}
          {area.sections.map(section => {
            const rules = section.permissions.filter(rule => shown.has(rule.id))
            if (rules.length === 0) return null
            const title = section.id ? t(`permissionSection.${section.id}`) : undefined
            return (
              <div
                key={section.id ?? 'main'}
                className='min-w-0'
              >
                {title ? <h4 className='pb-1 text-xs font-medium text-foreground-muted'>{title}</h4> : null}
                <ul
                  aria-label={title ?? name}
                  className='divide-y divide-surface-border/45'
                >
                  {rules.map(renderPermission)}
                </ul>
              </div>
            )
          })}
        </div>
      ) : null}
    </section>
  )
}
