'use client'

import { useTranslations } from 'next-intl'
import { Switch } from '@/components/ui/switch'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { SetupSettingsDraft } from './settings-draft'

export const ChecksSetupSection = ({
  draft,
  withImages,
  disabled,
  onChange
}: {
  draft: SetupSettingsDraft
  /** Images are only there with Docker. */
  withImages: boolean
  disabled: boolean
  onChange: (change: Partial<SetupSettingsDraft>) => void
}) => {
  const t = useTranslations('auth.setupSettings.checks')
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        label={t('releases')}
        controlId='setup-check-releases'
        description={t('releasesDescription')}
      >
        <Switch
          checked={draft.checkReleases}
          disabled={disabled}
          onCheckedChange={checkReleases => onChange({ checkReleases })}
        />
      </SettingsField>
      {withImages ? (
        <SettingsField
          label={t('images')}
          controlId='setup-check-images'
          description={t('imagesDescription')}
        >
          <Switch
            checked={draft.checkImages}
            disabled={disabled}
            onCheckedChange={checkImages => onChange({ checkImages })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}
