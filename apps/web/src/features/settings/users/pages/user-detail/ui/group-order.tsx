'use client'

import { useRef } from 'react'
import { IconArrowDown, IconArrowUp, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { RowActionButton } from '@/components/ui/row-actions'
import { useReorderFeedback } from '@/hooks/use-reorder-feedback'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserGroupOption } from '@/shared/contracts/auth-user'

/** The groups of a user in the order that decides between them, with buttons to change it. */
export const GroupOrder = ({
  groups,
  groupIds,
  disabled = false,
  onChange
}: {
  groups: readonly UserGroupOption[]
  groupIds: readonly string[]
  disabled?: boolean
  onChange: (groupIds: string[]) => void
}) => {
  const t = useTranslations('settingsUsers.user.groups')
  const list = useRef<HTMLDivElement>(null)
  const { reportMove, announcement } = useReorderFeedback(list)
  const names = new Map(groups.map(group => [group.id, group.name]))

  const move = (index: number, offset: 1 | -1) => {
    const id = groupIds[index]
    const next = groupIds.filter(other => other !== id)
    next.splice(index + offset, 0, id)
    onChange(next)
    reportMove(id, names.get(id) ?? id, index + offset + 1)
  }

  return (
    <div
      ref={list}
      className='min-w-0'
    >
      <span
        className='sr-only'
        role='status'
      >
        {announcement}
      </span>
      <ol
        aria-label={t('order')}
        className='-mx-2 grid min-w-0 gap-0.5'
      >
        {groupIds.map((id, index) => {
          const name = names.get(id)
          return (
            <li
              key={id}
              data-reorder-id={id}
              className='flex min-w-0 items-center gap-3 rounded-control px-2 py-1 text-sm touch:text-base/6'
            >
              <span
                aria-hidden
                className='w-5 shrink-0 text-right text-foreground-muted tabular-nums'
              >
                {index + 1}
              </span>
              <span className='min-w-0 flex-1 truncate'>
                {name === undefined ? (
                  id
                ) : (
                  <ResourceLink href={pagePath('/admin/security/groups/[id]', { id })}>{name}</ResourceLink>
                )}
              </span>
              <span className='flex shrink-0 items-center gap-1'>
                <RowActionButton
                  data-reorder-focus='earlier'
                  label={t('moveEarlier', { name: name ?? id })}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <IconArrowUp aria-hidden />
                </RowActionButton>
                <RowActionButton
                  data-reorder-focus='later'
                  label={t('moveLater', { name: name ?? id })}
                  disabled={disabled || index === groupIds.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <IconArrowDown aria-hidden />
                </RowActionButton>
                <RowActionButton
                  label={t('remove', { name: name ?? id })}
                  disabled={disabled}
                  onClick={() => onChange(groupIds.filter(other => other !== id))}
                >
                  <IconX aria-hidden />
                </RowActionButton>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
