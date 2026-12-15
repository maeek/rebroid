'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { AutomationTagsInput } from '../shared/automation-tags-input'
import type { AutomationFormState } from './builder-utils'

export function AutomationDetailsSection({
  form,
  onChange
}: {
  form: AutomationFormState
  onChange: (patch: Partial<AutomationFormState>) => void
}) {
  const t = useTranslations('automationEditor.details')
  return (
    <div className='grid min-w-0 gap-4'>
      <FormField
        controlId='automation-name'
        label={t('name')}
        field='name'
        layout='vertical'
        required
      >
        <Input
          value={form.name}
          required
          onChange={event => onChange({ name: event.target.value })}
        />
      </FormField>
      <AutomationTagsInput
        id='automation-tags'
        value={form.tags}
        onChange={tags => onChange({ tags })}
      />
      <FormField
        controlId='automation-description'
        label={t('description')}
        field='description'
        layout='vertical'
      >
        <Textarea
          value={form.description}
          className='min-h-28'
          onChange={event => onChange({ description: event.target.value })}
        />
      </FormField>
    </div>
  )
}
