'use client'

import type { RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { NumberInput } from '@/components/ui/number-input'
import { dockerOperationLimitFields } from './docker-operation-limit-fields'
import type { ActionFailure } from '@/hooks/use-action'
import type { DockerOperationLimits } from '@rebroid/core/contracts/settings-forms'

export type OperationLimitsDraft = Record<keyof DockerOperationLimits, string>

export const DockerOperationLimitsDialog = ({
  open,
  draft,
  pending,
  canSave,
  failure,
  finalFocus,
  onChange,
  onSave,
  onOpenChange
}: {
  open: boolean
  draft: OperationLimitsDraft
  pending: boolean
  canSave: boolean
  failure: ActionFailure | null
  finalFocus: RefObject<HTMLElement | null>
  onChange: (key: keyof DockerOperationLimits, value: string) => void
  onSave: () => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('platformServices.limits')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      editor
      finalFocus={finalFocus}
      title={t('dialog.title')}
      description={t('dialog.description')}
    >
      <DialogForm
        browserValidation
        submitLabel={t('dialog.save')}
        pendingLabel={t('dialog.saving')}
        pending={pending}
        submitDisabled={!canSave}
        failure={failure}
        failureTitle={t('dialog.saveFailed')}
        onSubmit={onSave}
      >
        <div className='grid gap-6'>
          {dockerOperationLimitFields.map(field => (
            <FormField
              key={field.key}
              controlId={`docker-limit-${field.key}`}
              layout='vertical'
              label={t(`fields.${field.key}.label`)}
              field={field.key}
              description={t(`fields.${field.key}.description`)}
            >
              <NumberInput
                unit={t(`fields.${field.key}.unit`)}
                min={field.min}
                max={field.max}
                step={1}
                required
                value={draft[field.key]}
                onChange={event => onChange(field.key, event.target.value)}
              />
            </FormField>
          ))}
        </div>
        <p className='text-sm text-foreground-muted'>{t('dialog.mutationsNote')}</p>
      </DialogForm>
    </FormDialog>
  )
}
