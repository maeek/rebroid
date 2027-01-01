'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { StarterTiles, type OfferedStarter } from '../../starters/starter-tiles'
import type { StarterId } from '../../starters/workflow-starters'

/** What else an empty workflow can begin with: a common job, or no machine at all. Gone with the first step. */
export const EmptyCanvasOffer = ({
  starters,
  canChangeLimits,
  hasMachine,
  onPick,
  onNoMachine
}: {
  starters: readonly OfferedStarter[]
  canChangeLimits: boolean
  hasMachine: boolean
  onPick: (id: StarterId) => void
  onNoMachine: () => void
}) => {
  const t = useTranslations('workflowStarters')
  const [open, setOpen] = useState(false)
  if (starters.length === 0 && !hasMachine) return null
  return (
    <div className='flex flex-wrap items-center justify-center gap-2'>
      {starters.length > 0 ? (
        <ResponsiveDialog
          open={open}
          onOpenChange={setOpen}
        >
          <ResponsiveDialogTrigger asChild>
            <Button
              type='button'
              variant='secondary'
            >
              {t('title')}
            </Button>
          </ResponsiveDialogTrigger>
          <ResponsiveDialogContent
            dialogClassName='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl'
            drawerClassName='max-h-[92dvh]'
          >
            <ResponsiveDialogBody>
              <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
              <StarterTiles
                starters={starters}
                canChangeLimits={canChangeLimits}
                onPick={id => {
                  setOpen(false)
                  onPick(id)
                }}
              />
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      ) : null}
      {hasMachine ? (
        <Button
          type='button'
          variant='ghost'
          onClick={onNoMachine}
        >
          {t('noMachine')}
        </Button>
      ) : null}
    </div>
  )
}
