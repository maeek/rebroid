'use client'

import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { QuestionDialog, QuestionHeading, type QuestionProps } from '@/shared/ui/remote-screen/question-dialog'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

/** Asks before RDP or a linked connection opens beside a workflow that uses the machine. */
export const WorkflowDialog = ({
  protocol,
  onConnect,
  ...question
}: QuestionProps & { protocol: RemoteDesktopProtocol; onConnect: () => void }) => {
  const t = useTranslations('virtualMachines.console.remote.workflow')
  return (
    <QuestionDialog {...question}>
      <QuestionHeading
        title={t('title')}
        description={t(protocol === 'rdp' ? 'description' : 'sharedDescription')}
      />
      <DialogActions
        submitLabel={t('connect')}
        onSubmit={onConnect}
      />
    </QuestionDialog>
  )
}
