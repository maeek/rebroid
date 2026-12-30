'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { allAreas, rulesOf } from '@/shared/permissions/access-areas'
import { changedPermissions, decisionOf } from '@/shared/permissions/access-levels'
import { ChangeDialog } from '@/shared/ui/change-list/change-dialog'
import { ChangeList, useChangeListLabels, type ChangeListItem } from '@/shared/ui/change-list/change-list'
import { usePermissionTexts } from './use-permission-texts'
import type { PermissionDecision } from '@/shared/permissions/access-levels'
import type { PermissionMap } from '@/shared/permissions/permissions'

const decisionTexts = { allow: 'granted', deny: 'denied', unset: 'unset' } as const satisfies Record<
  PermissionDecision,
  string
>

/** Every permission of a group that a save would change, by area, and whom it affects. */
export const PermissionReviewDialog = ({
  open,
  onOpenChange,
  saved,
  permissions,
  memberCount
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  saved: PermissionMap
  permissions: PermissionMap
  memberCount: number
}) => {
  const t = useTranslations('settingsUsers')
  const texts = usePermissionTexts()
  const labels = useChangeListLabels()
  const changed = new Set(changedPermissions(saved, permissions))
  const items = allAreas.flatMap((area): ChangeListItem[] => {
    const fields = rulesOf(area)
      .filter(rule => changed.has(rule.id))
      .map(rule => ({
        id: rule.id,
        label: texts.name(rule.id),
        before: t(`permissionEditor.review.${decisionTexts[decisionOf(saved, rule.id)]}`),
        after: t(`permissionEditor.review.${decisionTexts[decisionOf(permissions, rule.id)]}`)
      }))
    return fields.length > 0
      ? [{ id: area.id, title: t(`permissionArea.${area.id}.name`), status: 'update', fields }]
      : []
  })
  return (
    <ChangeDialog
      open={open}
      onOpenChange={onOpenChange}
      wide={false}
    >
      <div className='grid shrink-0 gap-1.5 pe-8'>
        <ResponsiveDialogTitle>{t('permissionEditor.review.title')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {t('permissionEditor.review.description', { count: changed.size, members: memberCount })}
        </ResponsiveDialogDescription>
      </div>
      <div className='scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]'>
        <ChangeList
          items={items}
          labels={labels}
        />
      </div>
      <div className='flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-surface-border pt-3'>
        <p className='min-w-0 flex-1 basis-64 text-sm text-foreground-muted'>
          {memberCount > 0 ? t('permissionEditor.review.screens') : null}
        </p>
        <Button
          type='button'
          variant='secondary'
          onClick={() => onOpenChange(false)}
        >
          {t('permissionEditor.review.close')}
        </Button>
      </div>
    </ChangeDialog>
  )
}
