'use client'

import { useState, type ReactNode } from 'react'
import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'

const passwordAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

const generatePassword = (minimumLength: number) => {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.max(24, minimumLength)))
  return Array.from(bytes, byte => passwordAlphabet.charAt(byte % passwordAlphabet.length)).join('')
}

const PasswordControl = ({
  value,
  minimumLength,
  onChange,
  id,
  ...field
}: {
  value: string
  minimumLength: number
  onChange: (password: string) => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const t = useTranslations('settingsUsers.password')
  const [visible, setVisible] = useState(false)
  const VisibilityIcon = visible ? IconEyeOff : IconEye
  return (
    <div className='flex w-full flex-wrap items-center gap-2'>
      <div className='relative min-w-36 flex-1'>
        <Input
          {...field}
          id={id}
          className='pr-11 touch:pr-12'
          value={value}
          type={visible ? 'text' : 'password'}
          required
          autoComplete='new-password'
          spellCheck={false}
          placeholder={t('placeholder', { count: Math.max(1, minimumLength) })}
          onChange={event => onChange(event.target.value)}
        />
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='absolute inset-y-0 right-0.5 my-auto touch:right-0'
          aria-label={visible ? t('hide') : t('show')}
          aria-controls={id}
          onClick={() => setVisible(current => !current)}
        >
          <VisibilityIcon aria-hidden='true' />
        </Button>
      </div>
      <div className='flex items-center gap-1'>
        <Button
          type='button'
          variant='secondary'
          aria-label={t('generatePassword')}
          onClick={() => onChange(generatePassword(minimumLength))}
        >
          {t('generate')}
        </Button>
        <CopyButton
          iconOnly
          size='icon-md'
          aria-label={t('copy')}
          value={value}
          disabled={!value}
        />
      </div>
    </div>
  )
}

/** A password that an administrator sets for somebody else: typed or generated, and copied to pass it on. */
export const NewPasswordField = ({
  label,
  description,
  error,
  ...control
}: {
  label: string
  description: ReactNode
  error?: string
  value: string
  /** From the account policy. */
  minimumLength: number
  onChange: (password: string) => void
}) => (
  <FormField
    layout='vertical'
    label={label}
    description={description}
    error={error}
    required
  >
    <PasswordControl {...control} />
  </FormField>
)
