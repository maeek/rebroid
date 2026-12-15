'use client'

import { useTranslations } from 'next-intl'
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { dockerOperationLimitFields } from './docker-operation-limit-fields'
import type { DockerOperationLimits } from '@/shared/contracts/docker-operation-limits'

export type OperationLimitsDraft = Record<keyof DockerOperationLimits, string>

export const DockerOperationLimitsDialog = ({
  draft,
  pending,
  canSave,
  error,
  onChange,
  onSave,
  onCancel
}: {
  draft: OperationLimitsDraft
  pending: boolean
  canSave: boolean
  error: string | null
  onChange: (key: keyof DockerOperationLimits, value: string) => void
  onSave: () => void
  onCancel: () => void
}) => {
  const t = useTranslations('platformServices.limits')
  return (
    <DialogContent
      data-editor-dialog=''
      className='sm:max-w-lg'
    >
      <DialogHeader>
        <DialogTitle>{t('dialog.title')}</DialogTitle>
        <DialogDescription>{t('dialog.description')}</DialogDescription>
      </DialogHeader>
      <form
        onSubmit={event => {
          event.preventDefault()
          onSave()
        }}
        className='grid gap-6'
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
              <NumericUnitInput
                type='number'
                unit={t(`fields.${field.key}.unit`)}
                className='w-[calc(100%-6rem)]'
                min={field.min}
                max={field.max}
                step={1}
                required
                disabled={pending}
                value={draft[field.key]}
                onChange={event => onChange(field.key, event.target.value)}
              />
            </FormField>
          ))}
        </div>
        <p className='text-sm text-foreground-muted'>{t('dialog.mutationsNote')}</p>
        {error ? (
          <Notice
            tone='danger'
            title={t('dialog.saveFailed')}
            description={error}
          />
        ) : null}
        <DialogActions
          onCancel={onCancel}
          pending={pending}
          pendingLabel={t('dialog.saving')}
          disabled={!canSave}
          submitLabel={t('dialog.save')}
        />
      </form>
    </DialogContent>
  )
}
