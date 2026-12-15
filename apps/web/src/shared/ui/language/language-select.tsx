'use client'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localeNames, locales, type Locale } from '@/i18n/locales'
import { cn } from '@/lib/utils'

/** A select of the supported languages, each named in itself. The caller gives the accessible name. */
export const LanguageSelect = ({
  value,
  onValueChange,
  label,
  disabled = false,
  size,
  className,
  ...fieldAttributes
}: {
  value: Locale
  onValueChange: (locale: Locale) => void
  /** Accessible name. Leave it out when a FormField labels the control. */
  label?: string
  /** Set by a surrounding FormField. */
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
}) => (
  <Select<Locale>
    {...fieldAttributes}
    value={value}
    onValueChange={onValueChange}
    disabled={disabled}
  >
    <SelectTrigger
      aria-label={label}
      size={size}
      className={cn('w-full', className)}
    >
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {locales.map(locale => (
        <SelectItem
          key={locale}
          value={locale}
          lang={locale}
        >
          {localeNames[locale]}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
)
