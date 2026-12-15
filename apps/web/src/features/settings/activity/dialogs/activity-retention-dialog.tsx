import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { useActivityController, useActivityData } from '../activity-context'

export const ActivityRetentionDialog = () => {
  const t = useTranslations('settingsActivity.retention')
  const controller = useActivityController()
  return (
    <Dialog
      open={controller.retentionOpen}
      onOpenChange={open => {
        if (!controller.isSavingRetention) controller.setRetentionOpen(open)
      }}
    >
      <DialogContent
        className='sm:max-w-md'
        showCloseButton={!controller.isSavingRetention}
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <RetentionForm />
      </DialogContent>
    </Dialog>
  )
}

function RetentionForm() {
  const t = useTranslations('settingsActivity.retention')
  const { auditRetentionDays } = useActivityData()
  const controller = useActivityController()
  const [days, setDays] = useState(String(auditRetentionDays))
  return (
    <form
      className='grid gap-6'
      onSubmit={event => {
        event.preventDefault()
        controller.saveRetention(Number(days))
      }}
    >
      <FormField
        modified={Number(days) !== auditRetentionDays}
        label={t('label')}
        description={t('hint', { min: 1, max: 3650, default: 30 })}
        layout='vertical'
      >
        <NumericUnitInput
          unit={t('unit')}
          type='number'
          required
          min={1}
          max={3650}
          step={1}
          disabled={controller.isSavingRetention}
          value={days}
          onChange={event => setDays(event.target.value)}
        />
      </FormField>
      <DialogActions
        pending={controller.isSavingRetention}
        pendingLabel={t('saving')}
        submitLabel={t('save')}
      />
    </form>
  )
}
