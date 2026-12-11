'use client'

import { useState } from 'react'
import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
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
  const [confirm, setConfirm] = useState(false)
  let status = inherited ? 'Uses the workflow secret' : 'No saved secret'
  if (saved) status = 'Secret saved'
  if (change === null) status = 'Secret will be removed'
  return (
    <div className='grid gap-2'>
      {typeof change === 'string' ? (
        <FormField
          label={`Replacement secret for ${label}`}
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
          <strong>{label}</strong> · {status}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        {change !== undefined ? (
          <Button
            type='button'
            variant='secondary'
            onClick={() => onChange(undefined)}
          >
            Undo secret change
          </Button>
        ) : (
          <Button
            type='button'
            variant='secondary'
            onClick={() => onChange('')}
          >
            {saved ? 'Replace secret' : 'Set secret'}
          </Button>
        )}
        {saved && change !== null ? (
          <Button
            type='button'
            variant='ghost'
            onClick={() => setConfirm(true)}
          >
            Remove secret
          </Button>
        ) : null}
      </div>
      <ConfirmMutationDialog
        open={confirm}
        title='Remove saved secret?'
        description={`Saving will remove the saved value for ${label}.`}
        confirmLabel='Remove secret'
        onConfirm={() => {
          onChange(null)
          setConfirm(false)
        }}
        onOpenChange={setConfirm}
      />
    </div>
  )
}
