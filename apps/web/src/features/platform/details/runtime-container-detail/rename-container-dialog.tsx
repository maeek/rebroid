'use client'

import { useState } from 'react'
import { containerNamePattern } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { renamePlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import type { DockerResourceRef } from '@/shared/contracts/platform'

export type RenameTarget = DockerResourceRef & { name: string }

const RenameForm = ({ target, onRenamed }: { target: RenameTarget; onRenamed: () => void }) => {
  const t = useTranslations('platformDetails.container.rename')
  const { run, pending, failure } = useAction()
  const [name, setName] = useState(target.name)
  const wanted = name.trim()
  const valid = containerNamePattern.test(wanted)
  return (
    <DialogForm
      submitLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      submitDisabled={!valid || wanted === target.name}
      failure={failure}
      failureTitle={t('errorTitle')}
      onSubmit={() =>
        void run(async () => {
          unwrapActionResult(
            await renamePlatformContainerAction({ hostId: target.hostId, id: target.id, name: wanted })
          )
          toast({ title: t('done'), variant: 'success' })
          onRenamed()
        })
      }
    >
      <FormField
        layout='vertical'
        label={t('name')}
        description={t('nameHint')}
        error={wanted && !valid ? t('invalid') : undefined}
      >
        <Input
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
          maxLength={128}
          value={name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
    </DialogForm>
  )
}

/** Gives a container another name, on its page and in the lists. */
export const RenameContainerDialog = ({
  target,
  onClose,
  onRenamed
}: {
  target: RenameTarget | null
  onClose: () => void
  onRenamed: () => void
}) => {
  const t = useTranslations('platformDetails.container.rename')
  // The form stays while the dialog closes.
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  return (
    <FormDialog
      open={target !== null}
      size='md'
      title={t('title')}
      description={t('description')}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      {shown ? (
        <RenameForm
          key={`${shown.hostId}/${shown.id}/${shown.name}`}
          target={shown}
          onRenamed={() => {
            onClose()
            onRenamed()
          }}
        />
      ) : null}
    </FormDialog>
  )
}
