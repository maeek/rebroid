import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { defaultModelFor, modelPurposes } from './provider-model-usage'
import type { AutomationAiProviderModelRole } from './provider-form-model'
import type { AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

export const ProviderModelDefaults = ({
  models,
  savedModels,
  disabled = false,
  loading = false,
  onChange
}: {
  models: AutomationAiProviderModel[]
  savedModels?: AutomationAiProviderModel[]
  disabled?: boolean
  loading?: boolean
  onChange: (index: number, role: AutomationAiProviderModelRole) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai')
  return (
    <SettingsSection
      icon={<IconAdjustmentsHorizontal />}
      title={t('defaults.title')}
      description={t('defaults.description')}
    >
      {modelPurposes.map(({ role }) => {
        const selected = defaultModelFor(models, role)
        const available = models.flatMap((model, index) =>
          model.enabled && model.roles.includes(role) ? [{ model, index }] : []
        )
        return (
          <SettingsField
            key={role}
            wide
            controlId={`default-model-${role}`}
            label={t(`purposes.${role}.label`)}
            modified={savedModels ? selected?.id !== defaultModelFor(savedModels, role)?.id : undefined}
            description={t(`purposes.${role}.description`)}
          >
            <Select
              value={selected ? String(models.indexOf(selected)) : ''}
              disabled={disabled || available.length === 0}
              onValueChange={value => onChange(Number(value), role)}
            >
              <SelectTrigger className='w-full'>
                <SelectValue placeholder={loading ? t('defaults.loading') : t('defaults.none')} />
              </SelectTrigger>
              <SelectContent>
                {available.map(({ model, index }) => (
                  <SelectItem
                    key={index}
                    value={String(index)}
                  >
                    {model.label || model.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsField>
        )
      })}
    </SettingsSection>
  )
}
