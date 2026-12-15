'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { buildAutomationTagCatalog, createAutomationTag } from '../shared/automation-tags'
import type { AutomationTag } from '@rebroid/core/automation/definition'

const createTagOption = (query: string) => {
  if (!query || query.length > 48) return null
  return { value: query, label: query }
}

export function AutomationTriggerTagPicker({
  suggestions,
  value,
  disabled,
  onChange
}: {
  suggestions: AutomationTag[]
  value: AutomationTag[]
  disabled: boolean
  onChange: (tags: AutomationTag[]) => void
}) {
  const t = useTranslations('automationTriggers.tagPicker')
  const catalog = useMemo(() => buildAutomationTagCatalog([], [...value, ...suggestions]), [value, suggestions])
  const byName = useMemo(() => new Map(catalog.map(tag => [tag.name, tag])), [catalog])
  return (
    <FormField
      label={t('label')}
      field='tags'
      description={t('description')}
      layout='vertical'
    >
      <MultiSelectCombobox
        options={catalog.map(tag => ({ value: tag.name, label: tag.name }))}
        value={value.map(tag => tag.name)}
        createOption={createTagOption}
        disabled={disabled}
        placeholder={t('placeholder')}
        emptyLabel={t('empty')}
        className='max-h-28 overflow-y-auto transform-gpu'
        onValueChange={names => onChange(names.map(name => byName.get(name) ?? createAutomationTag(name)))}
      />
    </FormField>
  )
}
