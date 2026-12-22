import { IconTextScan2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Skeleton } from '@/components/ui/skeleton'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { OcrServiceUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

// A language code, the same in every UI language.
const languageCodeExample = 'en'

const FieldSkeleton = () => <Skeleton className='touch-control h-9 w-44' />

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
  return (
    <SettingsSection
      icon={<IconTextScan2 />}
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('maxImageDimension')}
        field='maxImageDimension'
        controlId='ocr-max-image-dimension'
        description={t('maxImageDimensionDescription')}
        error={errors?.maxImageDimension && t('maxImageDimensionError', { min: 320, max: 4096 })}
      >
        {loading ? (
          <FieldSkeleton />
        ) : (
          <NumberInput
            id='ocr-max-image-dimension'
            unit='px'
            min={320}
            max={4096}
            disabled={disabled}
            value={Number.isNaN(settings.maxImageDimension) ? '' : settings.maxImageDimension}
            onChange={event => onChange({ maxImageDimension: event.target.valueAsNumber })}
          />
        )}
      </SettingsField>
      <SettingsField
        label={t('minConfidence')}
        field='minConfidence'
        controlId='ocr-min-confidence'
        description={t('minConfidenceDescription')}
        error={errors?.minConfidence && t('minConfidenceError')}
      >
        {loading ? (
          <FieldSkeleton />
        ) : (
          <NumberInput
            id='ocr-min-confidence'
            unit='/ 1'
            min={0}
            max={1}
            step='any'
            buttonStep={0.05}
            disabled={disabled}
            value={Number.isNaN(settings.minConfidence) ? '' : settings.minConfidence}
            onChange={event => onChange({ minConfidence: event.target.valueAsNumber })}
          />
        )}
      </SettingsField>
      <SettingsField
        label={t('language')}
        field='language'
        controlId='ocr-language'
        description={t('languageDescription')}
        error={errors?.language && t('languageError', { max: 16 })}
      >
        {loading ? (
          <FieldSkeleton />
        ) : (
          <Input
            id='ocr-language'
            className='w-44'
            disabled={disabled}
            value={settings.language}
            placeholder={languageCodeExample}
            autoComplete='off'
            spellCheck={false}
            onChange={event => onChange({ language: event.target.value })}
          />
        )}
      </SettingsField>
    </SettingsSection>
  )
}
