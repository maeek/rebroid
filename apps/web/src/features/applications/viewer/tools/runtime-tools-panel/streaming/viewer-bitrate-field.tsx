import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import type { FieldPath } from '@/components/ui/field-changes'

export const ViewerBitrateField = ({
  field,
  value,
  onValueChange,
  loading = false
}: {
  field?: FieldPath
  value: string
  onValueChange: (value: string) => void
  loading?: boolean
}) => {
  const t = useTranslations('viewer.streaming.settings')
  return (
    <FormField
      field={field}
      layout='vertical'
      label={t('bitrate')}
      description={t('bitrateDescription')}
    >
      <NumberSliderField
        loading={loading}
        value={value}
        min={1}
        max={32}
        step={0.5}
        suffix=' Mbps'
        layout='side-by-side'
        rangeLabel={t('bitrateRange')}
        onValueChange={onValueChange}
      />
    </FormField>
  )
}
