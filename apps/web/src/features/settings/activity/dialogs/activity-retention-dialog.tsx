import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { NumberInput } from '@/components/ui/number-input'
import { useActivityController, useActivityData } from '../activity-context'

export const ActivityRetentionDialog = () => {
  const t = useTranslations('settingsActivity.retention')
  const controller = useActivityController()
  return (
    <FormDialog
      open={controller.retentionOpen}
      onOpenChange={controller.setRetentionOpen}
      size='md'
      title={t('title')}
      description={t('description')}
    >
      <RetentionForm />
    </FormDialog>
  )
}

function RetentionForm() {
  const t = useTranslations('settingsActivity.retention')
  const { auditRetentionDays } = useActivityData()
  const controller = useActivityController()
  const [days, setDays] = useState(String(auditRetentionDays))
  return (
    <DialogForm
      browserValidation
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={controller.isSavingRetention}
      onSubmit={() => controller.saveRetention(Number(days))}
    >
      <FormField
        modified={Number(days) !== auditRetentionDays}
        label={t('label')}
        description={t('hint', { min: 1, max: 3650, default: 30 })}
        layout='vertical'
      >
        <NumberInput
          unit={t('unit')}
          required
          min={1}
          max={3650}
          step={1}
          value={days}
          onChange={event => setDays(event.target.value)}
        />
      </FormField>
    </DialogForm>
  )
}
