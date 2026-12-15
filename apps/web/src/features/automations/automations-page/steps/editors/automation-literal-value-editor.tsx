'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { literalKind as resolveLiteralKind, defaultLiteralValue } from '../value-ref/automation-value-ref-utils'

const literalInputValue = (value: unknown) => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

export function AutomationLiteralValueEditor({
  id,
  value,
  label,
  onChange
}: {
  id: string
  value: unknown
  label?: string
  onChange: (value: unknown) => void
}) {
  const t = useTranslations('automationSteps.literal')
  const kind = resolveLiteralKind(value)

  return (
    <div className='grid gap-x-form-column gap-y-3 md:grid-cols-[9rem_minmax(0,1fr)]'>
      <FormField
        controlId={`${id}-type`}
        label={t('type')}
        layout='vertical'
      >
        <Select
          value={kind}
          onValueChange={nextKind => onChange(defaultLiteralValue(nextKind))}
        >
          <SelectTrigger
            id={`${id}-type`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='string'>{t('kind.string')}</SelectItem>
            <SelectItem value='number'>{t('kind.number')}</SelectItem>
            <SelectItem value='boolean'>{t('kind.boolean')}</SelectItem>
            <SelectItem value='null'>{t('kind.null')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        controlId={id}
        label={label ?? t('value')}
        layout='vertical'
      >
        {kind === 'boolean' ? (
          <Select
            value={value === true ? 'true' : 'false'}
            onValueChange={nextValue => onChange(nextValue === 'true')}
          >
            <SelectTrigger
              id={id}
              className='w-full'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='true'>{t('true')}</SelectItem>
              <SelectItem value='false'>{t('false')}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={id}
            type={kind === 'number' ? 'number' : 'text'}
            className='w-full'
            disabled={kind === 'null'}
            value={kind === 'null' ? '' : literalInputValue(value)}
            onChange={event => onChange(kind === 'number' ? Number(event.target.value) || 0 : event.target.value)}
          />
        )}
      </FormField>
    </div>
  )
}
