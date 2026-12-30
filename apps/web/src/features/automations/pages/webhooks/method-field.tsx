'use client'

import { useEffect, useRef } from 'react'
import { webhookMethods, type WebhookMethod } from '@rebroid/core/automation/webhook'
import { IconCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { chosenSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export function WebhookMethodField({
  value,
  onChange,
  disabled = false
}: {
  value: WebhookMethod[]
  onChange: (value: WebhookMethod[]) => void
  disabled?: boolean
}) {
  const t = useTranslations('automationPages.webhooks.fields')
  return (
    <fieldset className='@container/methods min-w-0'>
      <legend className='text-sm font-medium leading-5 touch:text-base/6'>{t('methods')}</legend>
      <div className='mt-3 grid grid-cols-5 gap-1.5'>
        {webhookMethods.map(method => {
          const checked = value.includes(method)
          return (
            <Button
              key={method}
              type='button'
              role='checkbox'
              aria-checked={checked}
              variant='outline'
              disabled={disabled}
              className={cn(
                chosenSurfaceClassName,
                'min-w-0 gap-1 px-0 has-[>svg]:px-0 font-mono text-xs text-foreground-muted touch:min-h-11'
              )}
              onClick={() =>
                onChange(webhookMethods.filter(item => (item === method ? !checked : value.includes(item))))
              }
            >
              {checked && (
                <IconCheck
                  aria-hidden
                  className='hidden size-3.5 @min-[23rem]/methods:block'
                />
              )}
              {method}
            </Button>
          )
        })}
      </div>
      {value.includes('GET') && <p className='mt-2 text-xs leading-4 text-foreground-muted'>{t('getWarning')}</p>}
      {value.length === 0 && <p className='mt-2 text-xs leading-4 text-danger'>{t('methodRequired')}</p>}
    </fieldset>
  )
}

function localMinute(iso: string) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function WebhookExpiryField({
  value,
  onChange
}: {
  value: string | null
  onChange: (value: string | null) => void
}) {
  const t = useTranslations('automationPages.webhooks.fields')
  const field = useRef<HTMLInputElement>(null)
  // datetime-local uses the browser's timezone, which can differ from the server's.
  useEffect(() => {
    const input = field.current
    const local = value ? localMinute(value) : ''
    if (input && input.value !== local) {
      input.value = local
      input.setCustomValidity('')
    }
  }, [value])
  return (
    <FormField
      layout='vertical'
      label={t('expiresAt')}
      hint={t('expiresAtHint')}
      resetAction={value ? { label: t('clearExpiration'), onReset: () => onChange(null) } : undefined}
    >
      <Input
        type='datetime-local'
        ref={field}
        onChange={event => {
          const input = event.currentTarget
          const expiry = input.value ? new Date(input.value) : null
          input.setCustomValidity(expiry && expiry.getTime() <= Date.now() ? t('futureExpiration') : '')
          onChange(expiry && Number.isFinite(expiry.getTime()) ? expiry.toISOString() : null)
        }}
      />
    </FormField>
  )
}
