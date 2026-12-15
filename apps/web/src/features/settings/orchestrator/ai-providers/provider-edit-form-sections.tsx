import { useTranslations } from 'next-intl'
import { Switch } from '@/components/ui/switch'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { SettingsField } from '@/shared/ui/settings/settings-layout'
import { ProviderBillingIssueNotice } from './provider-billing-issue'
import { ProviderConnectionFields } from './provider-connection-fields'
import type { ProviderFormState } from './provider-form-model'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

export const ProviderConnectionSection = ({
  provider,
  billingIssue,
  containerId,
  onChange,
  disabled = false
}: {
  provider: ProviderFormState
  billingIssue?: AutomationAiProvider['billingIssue']
  containerId?: string
  onChange: (patch: Partial<ProviderFormState>) => void
  disabled?: boolean
}) => {
  const t = useTranslations('settingsOrchestrator.ai.connection')
  return (
    <fieldset
      disabled={disabled}
      className='grid min-w-0 gap-8'
    >
      <ProviderConnectionFields
        provider={provider}
        mode='edit'
        layout='settings'
        onChange={onChange}
        settingsSection={{
          description: t('description'),
          actions: containerId ? <ServiceConnectionLinks containerId={containerId} /> : undefined,
          notice: billingIssue ? <ProviderBillingIssueNotice issue={billingIssue} /> : undefined,
          leadingRows: (
            <SettingsField
              controlId='provider-edit-enabled'
              label={t('enabled')}
              field='enabled'
              description={t('enabledDescription')}
            >
              <Switch
                checked={provider.enabled}
                disabled={disabled}
                onCheckedChange={enabled => onChange({ enabled })}
              />
            </SettingsField>
          )
        }}
      />
    </fieldset>
  )
}
