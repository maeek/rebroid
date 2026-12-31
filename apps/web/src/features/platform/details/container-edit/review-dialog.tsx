'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { useAction } from '@/hooks/use-action'
import {
  editPlatformContainerAction,
  readPlatformContainerSettingsAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { ChangeDialog } from '@/shared/ui/change-list/change-dialog'
import { ChangeList, ChangeTally, useChangeListLabels } from '@/shared/ui/change-list/change-list'
import { changesOf, type ContainerDraft } from './container-draft'
import { MovedImageQuestion } from './moved-image-question'
import { useChangeItems } from './use-change-items'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type { ContainerSettingValues } from '@rebroid/core/contracts/docker'

interface ReviewProps {
  container: DockerResourceRef
  values: ContainerSettingValues
  draft: ContainerDraft
  onClose: () => void
  /** The host replaces the container now. */
  onStarted: (jobId: string) => void
}

const ReviewBody = ({ container, values, draft, onClose, onStarted }: ReviewProps) => {
  const t = useTranslations('platformContainerEdit')
  const labels = useChangeListLabels()
  const items = useChangeItems()(draft, values)
  const { run, pending, failure } = useAction()
  const [hasMoved, setHasMoved] = useState(values.image.hasMoved)
  const [accepted, setAccepted] = useState(false)

  const apply = () =>
    run(async () => {
      const result = await editPlatformContainerAction({
        ...container,
        changes: changesOf(draft, values),
        acceptNewImage: hasMoved && accepted
      })
      if (!result.ok && !hasMoved) {
        // The name may have got another image while the form was open. Then the refusal comes with the question.
        const now = await readPlatformContainerSettingsAction(container)
        if (now.ok && now.data.values?.image.hasMoved) setHasMoved(true)
      }
      onStarted(unwrapActionResult(result).id)
    })

  return (
    <>
      <div className='grid shrink-0 gap-1.5 pe-8'>
        <ResponsiveDialogTitle>{t('changes.title')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {t('changes.count', { count: items.length, name: values.name })}
        </ResponsiveDialogDescription>
      </div>
      {items.length > 5 ? (
        <ChangeTally
          items={items}
          labels={labels}
        />
      ) : null}
      <div className='scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]'>
        <ChangeList
          items={items}
          labels={labels}
        />
      </div>
      <div className='grid shrink-0 gap-3 border-t border-surface-border pt-3'>
        {hasMoved ? (
          <MovedImageQuestion
            image={values.image.reference}
            accepted={accepted}
            disabled={pending}
            onAcceptedChange={setAccepted}
          />
        ) : null}
        {failure ? (
          <Notice
            tone='danger'
            title={t('saveRefused')}
            description={failure.message}
          />
        ) : null}
        <div className='grid gap-1 text-sm text-foreground-muted'>
          <p>{t(values.running ? 'changes.recreated' : 'changes.recreatedStopped')}</p>
          {values.composeProject === null ? null : <p>{t('changes.compose', { project: values.composeProject })}</p>}
        </div>
        <div className='flex flex-wrap justify-end gap-2'>
          <Button
            type='button'
            variant='secondary'
            disabled={pending}
            onClick={onClose}
          >
            {t('changes.back')}
          </Button>
          <MutationButton
            type='button'
            pending={pending}
            pendingLabel={t('changes.applying')}
            disabled={hasMoved && !accepted}
            onClick={() => void apply()}
          >
            {t('changes.apply')}
          </MutationButton>
        </div>
      </div>
    </>
  )
}

/** What an edit changes and what it costs, before the container is replaced. */
export const ReviewDialog = ({ open, ...props }: ReviewProps & { open: boolean }) => (
  <ChangeDialog
    open={open}
    wide={false}
    onOpenChange={next => {
      if (!next) props.onClose()
    }}
  >
    {open ? <ReviewBody {...props} /> : null}
  </ChangeDialog>
)
