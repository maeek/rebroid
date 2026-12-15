import { Fragment } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { InlineUnitInput } from '@/components/ui/numeric-unit-input'
import { Section } from '@/components/ui/section'
import type { OcrServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

// A language code, the same in every UI language.
const languageCodeExample = 'en'

export const OcrServiceFields = ({
  settings,
  disabled,
  loading,
  errors,
  onChange
}: {
  settings: OcrServiceUiSettings
  disabled: boolean
  loading: boolean
  errors?: Partial<Record<keyof OcrServiceUiSettings, string[]>>
  onChange: (patch: Partial<OcrServiceUiSettings>) => void
}) => {
  const t = useTranslations('platformServices.ocr')
  const FieldsBoundary = loading ? FormLoadingBoundary : Fragment
  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
    >
      <FieldsBoundary>
        <div className='grid gap-x-form-column gap-y-4 md:grid-cols-2 xl:grid-cols-3'>
          <FormField
            layout='vertical'
            label={t('maxImageDimension')}
            field='maxImageDimension'
            description={t('maxImageDimensionDescription')}
            error={errors?.maxImageDimension && t('maxImageDimensionError', { min: 320, max: 4096 })}
          >
            <InlineUnitInput
              unit='px'
              min={320}
              max={4096}
              disabled={disabled}
              value={Number.isNaN(settings.maxImageDimension) ? '' : settings.maxImageDimension}
              onChange={event => onChange({ maxImageDimension: event.target.valueAsNumber })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('minConfidence')}
            field='minConfidence'
            description={t('minConfidenceDescription')}
            error={errors?.minConfidence && t('minConfidenceError')}
          >
            <InlineUnitInput
              unit='/ 1'
              min={0}
              max={1}
              step='any'
              disabled={disabled}
              value={Number.isNaN(settings.minConfidence) ? '' : settings.minConfidence}
              onChange={event => onChange({ minConfidence: event.target.valueAsNumber })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('language')}
            field='language'
            description={t('languageDescription')}
            error={errors?.language && t('languageError', { max: 16 })}
          >
            <Input
              disabled={disabled}
              value={settings.language}
              placeholder={languageCodeExample}
              onChange={event => onChange({ language: event.target.value })}
            />
          </FormField>
        </div>
      </FieldsBoundary>
    </Section>
  )
}
