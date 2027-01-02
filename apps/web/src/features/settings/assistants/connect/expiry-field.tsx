import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { apiTokenExpiryDays } from '@/shared/contracts/api-token'

const choicesWithin = (maxDays: number) => apiTokenExpiryDays.filter(days => days <= maxDays)

/** 90 days, or the longest that the administrator allows. */
export const defaultExpiryDays = (maxDays: number): number => choicesWithin(Math.min(maxDays, 90)).at(-1) ?? 7

export const ExpiryField = ({
  maxDays,
  value,
  onChange
}: {
  maxDays: number
  value: number
  onChange: (days: number) => void
}) => {
  const t = useTranslations('settingsAssistants.expiry')
  return (
    <FormField
      label={t('label')}
      layout='vertical'
    >
      <Select
        value={String(value)}
        onValueChange={days => onChange(Number(days))}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choicesWithin(maxDays).map(days => (
            <SelectItem
              key={days}
              value={String(days)}
            >
              {t('days', { days })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}
