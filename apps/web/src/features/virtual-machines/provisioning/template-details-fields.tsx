'use client'

import { useId } from 'react'
import { machineTemplateLimits } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { formGridClassName } from './form-grid'

export type TemplateDetails = {
  name: string
  description: string
  /** Null for no limit. */
  maxPerUser: number | null
  enabled: boolean
}

export const emptyTemplateDetails = (name = ''): TemplateDetails => ({
  name,
  description: '',
  maxPerUser: 1,
  enabled: true
})

/** A template's name, description, per-person limit and availability. */
export const TemplateDetailsFields = ({
  details,
  showErrors,
  stacked = false,
  onChange
}: {
  details: TemplateDetails
  showErrors: boolean
  /** One column, for narrow places such as a dialog. */
  stacked?: boolean
  onChange: (details: TemplateDetails) => void
}) => {
  const t = useTranslations('virtualMachines.templates.form')
  const id = useId()
  const limited = details.maxPerUser !== null
  return (
    <div className={stacked ? 'grid gap-5' : formGridClassName}>
      <FormField
        layout='vertical'
        label={t('name')}
        required
        error={showErrors && !details.name.trim() ? t('nameMissing') : undefined}
      >
        <Input
          value={details.name}
          maxLength={machineTemplateLimits.maxNameLength}
          required
          placeholder={t('namePlaceholder')}
          onChange={event => onChange({ ...details, name: event.target.value })}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('limit')}
      >
        <div className='flex min-w-0 items-center gap-2'>
          <SegmentedControl
            aria-label={t('limit')}
            className='shrink-0'
            value={limited ? 'set' : 'none'}
            onValueChange={value => onChange({ ...details, maxPerUser: value === 'set' ? 1 : null })}
            options={[
              { value: 'set', label: t('limitSet') },
              { value: 'none', label: t('limitNone') }
            ]}
          />
          {limited ? (
            <NumberInput
              aria-label={t('limit')}
              unit='VM'
              min={1}
              max={machineTemplateLimits.maxMachinesPerUser}
              className='w-28'
              value={details.maxPerUser ?? 1}
              onChange={event =>
                onChange({
                  ...details,
                  maxPerUser: Math.min(
                    machineTemplateLimits.maxMachinesPerUser,
                    Math.max(1, Math.round(event.target.valueAsNumber || 1))
                  )
                })
              }
            />
          ) : null}
        </div>
      </FormField>
      <FormField
        layout='vertical'
        label={t('descriptionLabel')}
        className={stacked ? undefined : 'md:col-span-2'}
      >
        <Textarea
          value={details.description}
          maxLength={machineTemplateLimits.maxDescriptionLength}
          rows={2}
          placeholder={t('descriptionPlaceholder')}
          onChange={event => onChange({ ...details, description: event.target.value })}
        />
      </FormField>
      <div
        className={cn(
          'flex items-center justify-between gap-4 border-t border-surface-border/60 pt-4',
          !stacked && 'md:col-span-2'
        )}
      >
        <label
          htmlFor={`${id}-enabled`}
          className='grid gap-0.5'
        >
          <span className='text-sm font-medium'>{t('enabled')}</span>
          <span className='text-xs text-foreground-muted'>{t('enabledDescription')}</span>
        </label>
        <Switch
          id={`${id}-enabled`}
          checked={details.enabled}
          onCheckedChange={enabled => onChange({ ...details, enabled })}
        />
      </div>
    </div>
  )
}
