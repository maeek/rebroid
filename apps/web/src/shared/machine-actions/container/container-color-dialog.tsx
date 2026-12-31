'use client'

import { useState } from 'react'
import { machineColorOf } from '@rebroid/core/machines/colors'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { setContainerWorkspaceColorAction } from '@/server/orchestrator/container-workspaces/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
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
  const [color, setColor] = useState(() => machineColorOf(saved))
  const { run, pending, failure } = useAction()

  const save = () =>
    run(async () => onSaved(unwrapActionResult(await setContainerWorkspaceColorAction({ id, change: { color } }))))

  return (
    <DialogForm
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={pending}
      failure={failure}
      onSubmit={() => void save()}
    >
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
    </DialogForm>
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
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      size='md'
      title={t('title')}
      description={t('description')}
    >
      <ContainerColorForm
        workspace={workspace}
        onSaved={saved => {
          onSaved(saved)
          onOpenChange(false)
        }}
      />
    </FormDialog>
  )
}
