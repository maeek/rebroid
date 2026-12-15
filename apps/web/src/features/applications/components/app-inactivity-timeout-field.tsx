import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { lifecycleFieldClassName } from './app-form-utils'

export const AppInactivityTimeoutField = ({
  values,
  modified,
  onChange,
  timeoutError,
  disabled
}: {
  values: { inactivityTimeoutSeconds: string }
  modified?: Partial<Record<'inactivityTimeoutSeconds', boolean>>
  onChange: (patch: { inactivityTimeoutSeconds: string }) => void
  timeoutError?: string
  disabled?: boolean
}) => {
  const t = useTranslations('applications.components.lifecycle')
  return (
    <FormField
      label={t('inactivityTimeout')}
      modified={modified?.inactivityTimeoutSeconds}
      error={timeoutError}
      description={t('inactivityTimeoutDescription')}
      layout='vertical'
      className={lifecycleFieldClassName}
      controlOwnsLoading
    >
      <NumberSliderField
        layout='side-by-side'
        showSlider={false}
        clampOnBlur={false}
        name='inactivityTimeoutSeconds'
        disabled={disabled}
        value={values.inactivityTimeoutSeconds}
        required
        min={-1}
        max={86400}
        inputSuffix={t('secondsSuffix')}
        onValueChange={inactivityTimeoutSeconds => onChange({ inactivityTimeoutSeconds })}
      />
    </FormField>
  )
}
