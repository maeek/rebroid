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
import { useAction } from '@/hooks/use-action'
import { saveWorkspaceRegistryAction } from '@/server/orchestrator/container-workspaces/registry-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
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
  const [url, setUrl] = useState(registry?.url ?? '')
  const [checked, setChecked] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const link = url.trim()
  const invalid = !isWorkspaceRegistryUrl(link)
  const fieldErrors = failure?.details?.fieldErrors
  const taken = fieldErrors?.url !== undefined

  const save = async () => {
    setChecked(true)
    if (invalid) return
    await run(async () => onSaved(unwrapActionResult(await saveWorkspaceRegistryAction(registry?.id ?? null, link))))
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
            clearFailure()
          }}
        />
      </FormField>
      {failure && !taken ? (
        <Notice
          tone='danger'
          title={failure.message}
          requestId={failure.requestId}
        >
          {fieldErrors?.file?.[0]}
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
