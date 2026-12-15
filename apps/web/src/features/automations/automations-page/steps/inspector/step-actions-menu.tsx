'use client'

import { useId, useRef, useState } from 'react'
import {
  IconArrowDown,
  IconArrowsExchange,
  IconArrowUp,
  IconCopyPlus,
  IconDotsVertical,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { AutomationActionPicker } from '../catalog/automation-action-picker'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** What can be done to the selected step from the inspector, where touch screens have no card toolbar. */
export type StepMenuActions = {
  canMoveUp: boolean
  canMoveDown: boolean
  onMove: (offset: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
}

/** Swapping an action keeps the step in place and starts the new action from its default settings. */
type ReplaceAction = {
  commands: AutomationCommand[]
  value: string
  onReplace: (uses: string) => void
}

const itemClassName = 'gap-2 px-3 py-2'

export function StepActionsMenu({ actions, replace }: { actions?: StepMenuActions; replace?: ReplaceAction }) {
  const t = useTranslations('automationSteps.stepMenu')
  const [replaceOpen, setReplaceOpen] = useState(false)
  const searchId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  // The replace dialog opens once the menu has closed, so focus never lands between the two.
  const replaceOnClose = useRef(false)

  if (!actions && !replace) return null
  return (
    <>
      <DropdownMenu
        onOpenChangeComplete={open => {
          if (open || !replaceOnClose.current) return
          replaceOnClose.current = false
          setReplaceOpen(true)
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type='button'
            variant='ghost'
            size='icon-md'
            aria-label={t('more')}
          >
            <IconDotsVertical
              aria-hidden
              className='size-4'
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='end'
          className='min-w-44'
        >
          {actions ? (
            <>
              <DropdownMenuItem
                className={itemClassName}
                disabled={!actions.canMoveUp}
                onSelect={() => actions.onMove(-1)}
              >
                <IconArrowUp
                  aria-hidden
                  className='size-4'
                />
                {t('moveUp')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className={itemClassName}
                disabled={!actions.canMoveDown}
                onSelect={() => actions.onMove(1)}
              >
                <IconArrowDown
                  aria-hidden
                  className='size-4'
                />
                {t('moveDown')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className={itemClassName}
                onSelect={actions.onDuplicate}
              >
                <IconCopyPlus
                  aria-hidden
                  className='size-4'
                />
                {t('duplicate')}
              </DropdownMenuItem>
            </>
          ) : null}
          {replace ? (
            <DropdownMenuItem
              className={itemClassName}
              onSelect={() => {
                replaceOnClose.current = true
              }}
            >
              <IconArrowsExchange
                aria-hidden
                className='size-4'
              />
              {t('replace')}
            </DropdownMenuItem>
          ) : null}
          {actions ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className={`${itemClassName} text-danger`}
                onSelect={actions.onDelete}
              >
                <IconTrash
                  aria-hidden
                  className='size-4'
                />
                {t('delete')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {replace ? (
        <Dialog
          open={replaceOpen}
          onOpenChange={setReplaceOpen}
        >
          <DialogContent
            className='max-w-full gap-4 sm:max-w-lg'
            initialFocus={() => document.getElementById(searchId)}
            finalFocus={triggerRef}
          >
            <DialogTitle>{t('replace')}</DialogTitle>
            <DialogDescription>{t('replaceDescription')}</DialogDescription>
            <div className='grid min-w-0 gap-2'>
              <AutomationActionPicker
                inline
                id={searchId}
                aria-label={t('searchActions')}
                commands={replace.commands}
                value={replace.value}
                onChange={uses => {
                  setReplaceOpen(false)
                  if (uses !== replace.value) replace.onReplace(uses)
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  )
}
