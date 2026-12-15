'use client'

import { useState } from 'react'
import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'

export function SavedSecretField({
  label,
  saved,
  inherited,
  error,
  change,
  onChange
}: {
  label: string
  saved: boolean
  inherited?: boolean
  error?: string
  change: string | null | undefined
  onChange: (value: string | null | undefined) => void
}) {
  const t = useTranslations('automationEditor.secret')
  const [confirm, setConfirm] = useState(false)
  let status = inherited ? t('statusInherited') : t('statusNone')
  if (saved) status = t('statusSaved')
  if (change === null) status = t('statusRemoving')
  return (
    <div className='grid gap-2'>
      {typeof change === 'string' ? (
        <FormField
          label={t('replacementLabel', { label })}
          error={error}
          layout='vertical'
        >
          <Input
            type='password'
            autoComplete='new-password'
            maxLength={maxWorkflowInputValueLength}
            value={change}
            onChange={event => onChange(event.target.value)}
          />
        </FormField>
      ) : (
        <p className='text-sm'>
          {t.rich('statusLine', { label, status, strong: chunks => <strong>{chunks}</strong> })}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        {change !== undefined ? (
          <Button
            type='button'
            variant='secondary'
            onClick={() => onChange(undefined)}
          >
            {t('undo')}
          </Button>
        ) : (
          <Button
            type='button'
            variant='secondary'
            onClick={() => onChange('')}
          >
            {saved ? t('replace') : t('set')}
          </Button>
        )}
        {saved && change !== null ? (
          <Button
            type='button'
            variant='ghost'
            onClick={() => setConfirm(true)}
          >
            {t('remove')}
          </Button>
        ) : null}
      </div>
      <ConfirmMutationDialog
        open={confirm}
        title={t('removeTitle')}
        description={t('removeDescription', { label })}
        confirmLabel={t('remove')}
        onConfirm={() => {
          onChange(null)
          setConfirm(false)
        }}
        onOpenChange={setConfirm}
      />
    </div>
  )
}
