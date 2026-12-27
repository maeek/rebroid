'use client'

import { useState } from 'react'
import { machineColorOf } from '@rebroid/core/machines/colors'
import { useTranslations } from 'next-intl'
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
import { useFailureText } from '@/hooks/use-failure-text'
import { setContainerWorkspaceColorAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { MachineColorPicker } from '@/shared/ui/machine-icon/machine-color-picker'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

type ColoredWorkspace = Pick<ContainerWorkspace, 'id' | 'name' | 'color' | 'image'>

const ContainerColorForm = ({
  workspace: { id, name, color: saved, image },
  onSaved
}: {
  workspace: ColoredWorkspace
  onSaved: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.color')
  const failureText = useFailureText()
  const [color, setColor] = useState(() => machineColorOf(saved))
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  const save = async () => {
    setPending(true)
    setFailure(null)
    try {
      const result = await setContainerWorkspaceColorAction(id, { color })
      if (result.ok) onSaved(result.data)
      else setFailure(result.error)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <div className='flex min-w-0 items-center gap-3 rounded-control bg-surface-band p-3'>
        <WorkspaceIconTile
          imageId={image.id}
          name={name}
          color={color}
        />
        <span className='truncate text-sm font-medium'>{name}</span>
      </div>
      <MachineColorPicker
        name={name}
        value={color}
        disabled={pending}
        onChange={setColor}
      />
      {failure ? (
        <Notice
          tone='danger'
          title={failureText.message(new ActionResultError(failure))}
          requestId={failure.requestId}
        />
      ) : null}
      <DialogActions
        submitLabel={t('save')}
        pending={pending}
        pendingLabel={t('saving')}
        onSubmit={() => void save()}
      />
    </>
  )
}

/** Changes the color of one container's icon. */
export const ContainerColorDialog = ({
  workspace,
  open,
  onOpenChange,
  onSaved
}: {
  workspace: ColoredWorkspace
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.color')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <ContainerColorForm
            workspace={workspace}
            onSaved={saved => {
              onSaved(saved)
              onOpenChange(false)
            }}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
