'use client'

import { useState } from 'react'
import { IconCopy } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { readUserGroupsAction } from '@/server/users/actions/read-user-groups-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { PermissionMap } from '@/shared/permissions/permissions'

/** Takes over the permissions of another group, which it reads when it opens. */
export const CopyPermissionsButton = ({
  currentGroupId,
  disabled = false,
  onCopy
}: {
  currentGroupId?: string
  disabled?: boolean
  onCopy: (permissions: PermissionMap) => void
}) => {
  const t = useTranslations('settingsUsers.permissionEditor.copy')
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState<UserGroup[]>()
  const { run } = useAction()

  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) return
    void run(async () => setGroups(unwrapActionResult(await readUserGroupsAction())), {
      failed: error => {
        setOpen(false)
        toast({
          title: t('failed'),
          description: error instanceof Error ? error.message : undefined,
          variant: 'danger'
        })
      }
    })
  }

  return (
    <Popover
      open={open}
      onOpenChange={changeOpen}
    >
      <PopoverTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          size='sm'
          disabled={disabled}
        >
          <IconCopy className='size-4' />
          {t('trigger')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='end'
        className='w-80 max-w-[calc(100vw-2rem)] p-2'
      >
        {groups ? (
          <SingleSelectCombobox
            inline
            aria-label={t('trigger')}
            value=''
            // Administrators have every permission by themselves, so their group holds none to copy.
            options={groups
              .filter(group => group.id !== currentGroupId && group.id !== administratorsGroupId)
              .map(group => ({ value: group.id, label: group.name, description: group.description || undefined }))}
            onValueChange={id => {
              const source = groups.find(group => group.id === id)
              if (!source) return
              onCopy({ ...source.permissions })
              setOpen(false)
              toast({ title: t('done', { name: source.name }), variant: 'success' })
            }}
          />
        ) : (
          <Skeleton className='h-9 w-full' />
        )}
      </PopoverContent>
    </Popover>
  )
}
