'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { deleteContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { ignoreEnter } from '../ignore-enter'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

type DeleteWorkspaceProps = {
  workspace: Pick<ContainerWorkspace, 'id' | 'name' | 'keepsHome'>
  /** The orchestrator took the request and deletes the workspace now. */
  onDeleted: (workspace: ContainerWorkspace) => void
}

const DeleteWorkspaceForm = ({ workspace, onDeleted }: DeleteWorkspaceProps) => {
  const t = useTranslations('containerWorkspaces.delete')
  const homeId = useId()
  const [deleteHome, setDeleteHome] = useState(false)
  const { run, pending, failure } = useAction()

  const remove = () =>
    run(async () => {
      const result = await deleteContainerWorkspaceAction({
        id: workspace.id,
        removal: {
          deleteHome: deleteHome || !workspace.keepsHome
        }
      })
      onDeleted(unwrapActionResult(result))
    })

  return (
    <DialogForm
      submitLabel={t('confirm')}
      submitVariant='danger'
      pendingLabel={t('pending')}
      pending={pending}
      failure={failure}
      onSubmit={() => void remove()}
    >
      {workspace.keepsHome ? (
        <label
          htmlFor={homeId}
          className='flex cursor-pointer items-start gap-3'
        >
          <Checkbox
            id={homeId}
            checked={deleteHome}
            disabled={pending}
            aria-labelledby={`${homeId}-label`}
            aria-describedby={`${homeId}-note`}
            onCheckedChange={next => setDeleteHome(next === true)}
            onKeyDown={ignoreEnter}
            className='mt-0.5'
          />
          <span className='grid gap-0.5'>
            <span
              id={`${homeId}-label`}
              className='text-sm font-medium'
            >
              {t('home')}
            </span>
            <span
              id={`${homeId}-note`}
              className='text-xs text-foreground-muted'
            >
              {deleteHome ? t('homeDeleted') : t('homeKept')}
            </span>
          </span>
        </label>
      ) : null}
    </DialogForm>
  )
}

/** Deletes a workspace. Its home folder stays unless it is ticked here, or is not kept anyway. */
export const DeleteWorkspaceDialog = ({
  open,
  onOpenChange,
  ...form
}: DeleteWorkspaceProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('containerWorkspaces.delete')
  const { id, name, keepsHome } = form.workspace
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { name })}
      description={
        <RunAwareDescription machines={[{ kind: 'container-workspace', id }]}>
          {t(keepsHome ? 'description' : 'descriptionWithFiles')}
        </RunAwareDescription>
      }
    >
      <DeleteWorkspaceForm {...form} />
    </FormDialog>
  )
}
