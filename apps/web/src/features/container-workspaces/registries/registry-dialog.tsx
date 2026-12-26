'use client'

import { useState } from 'react'
import { isWorkspaceRegistryUrl, workspaceRegistryLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { saveWorkspaceRegistryAction } from '@/server/orchestrator/container-workspaces/registry-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import type { WorkspaceRegistry } from '@/shared/contracts/container-workspaces'

/** An example, the same in every language. */
const exampleUrl = 'https://example.com/registry.json'

const RegistryForm = ({
  registry,
  onSaved
}: {
  registry: WorkspaceRegistry | null
  onSaved: (registry: WorkspaceRegistry) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries.dialog')
  const failureText = useFailureText()
  const [url, setUrl] = useState(registry?.url ?? '')
  const [checked, setChecked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const link = url.trim()
  const invalid = !isWorkspaceRegistryUrl(link)
  const taken = failure?.fieldErrors?.url !== undefined

  const save = async () => {
    setChecked(true)
    if (invalid) return
    setPending(true)
    setFailure(null)
    try {
      const result = await saveWorkspaceRegistryAction(registry?.id ?? null, link)
      if (result.ok) onSaved(result.data)
      else setFailure(result.error)
    } finally {
      setPending(false)
    }
  }

  const linkError = () => {
    if (taken) return t('taken')
    return checked && invalid ? t('invalid') : undefined
  }
  return (
    <>
      <FormField
        layout='vertical'
        required
        label={t('link')}
        error={linkError()}
      >
        <Input
          type='url'
          inputMode='url'
          value={url}
          maxLength={workspaceRegistryLimits.url}
          required
          disabled={pending}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          placeholder={exampleUrl}
          onChange={event => {
            setUrl(event.target.value)
            setFailure(null)
          }}
        />
      </FormField>
      {failure && !taken ? (
        <Notice
          tone='danger'
          title={failureText.message(new ActionResultError(failure))}
          requestId={failure.requestId}
        >
          {failure.fieldErrors?.file?.[0]}
        </Notice>
      ) : null}
      <DialogActions
        submitLabel={registry ? t('save') : t('add')}
        pending={pending}
        pendingLabel={t('reading')}
        onSubmit={() => void save()}
      />
    </>
  )
}

/** Adds the link to a registry, or changes it. Either reads the file behind it. */
export const RegistryDialog = ({
  registry,
  open,
  onOpenChange,
  onSaved
}: {
  /** The one to change, or null for a new one. */
  registry: WorkspaceRegistry | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (registry: WorkspaceRegistry) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries.dialog')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-lg'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>
              {registry ? t('editTitle', { name: registry.name }) : t('addTitle')}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <RegistryForm
            registry={registry}
            onSaved={onSaved}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
