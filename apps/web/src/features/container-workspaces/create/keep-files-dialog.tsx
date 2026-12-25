'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

type Choice = 'keep' | 'delete'

/** Asks what happens to the files of a new container, where the template leaves that to the user. */
export const KeepFilesDialog = ({
  template,
  pending,
  failure,
  onClose,
  onStart
}: {
  /** The template to start, or null while the dialog is closed. */
  template: WorkspaceTemplate | null
  pending: boolean
  failure: unknown
  onClose: () => void
  onStart: (template: WorkspaceTemplate, keepHome: boolean) => void
}) => {
  const t = useTranslations('containerWorkspaces.create')
  const failureText = useFailureText()
  const [choice, setChoice] = useState<Choice>('keep')
  // Keeps the name in the dialog while it closes.
  const { payload, onOpenChangeComplete } = useDialogPayload(template)
  const shown = template ?? payload

  return (
    <ResponsiveDialog
      open={template !== null}
      onOpenChange={open => {
        if (!open && !pending) onClose()
      }}
      onOpenChangeComplete={open => {
        onOpenChangeComplete(open)
        if (!open) setChoice('keep')
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[92dvh]'
      >
        {shown ? (
          <ResponsiveDialogBody>
            <DialogHeader>
              <ResponsiveDialogTitle className='pe-8 [overflow-wrap:anywhere]'>
                {t('files.title', { name: shown.name })}
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{t('files.description')}</ResponsiveDialogDescription>
            </DialogHeader>
            <ChoiceTiles
              label={t('files.label')}
              value={choice}
              disabled={pending}
              onValueChange={setChoice}
              options={[
                { value: 'keep', title: t('files.keep'), detail: t('files.keepDetail') },
                { value: 'delete', title: t('files.delete'), detail: t('files.deleteDetail') }
              ]}
            />
            {failure ? (
              <Notice
                tone='danger'
                title={failureText.message(failure)}
                requestId={failure instanceof ActionResultError ? failure.failure.requestId : undefined}
              />
            ) : null}
            <DialogActions
              submitLabel={t('start')}
              pending={pending}
              pendingLabel={t('starting')}
              onSubmit={() => onStart(shown, choice === 'keep')}
            />
          </ResponsiveDialogBody>
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
