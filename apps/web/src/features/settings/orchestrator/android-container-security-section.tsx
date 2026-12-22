import { IconShieldLock } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { pagePath } from '@/shared/navigation/path'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { AndroidContainerSecuritySettings } from '@rebroid/core/android/redroid-runtime'

const securityAuditHref = pagePath('/admin/security/security-audit')

export const AndroidContainerSecuritySection = ({
  settings,
  savedSettings,
  loading,
  disabled,
  onChange
}: {
  settings: AndroidContainerSecuritySettings
  savedSettings: AndroidContainerSecuritySettings
  loading: boolean
  disabled: boolean
  onChange: (settings: AndroidContainerSecuritySettings) => void
}) => {
  const t = useTranslations('settingsOrchestrator.runtime.containerSecurity')
  const profiles = [
    { value: 'privileged', label: t('profiles.privileged.label') },
    { value: 'restricted', label: t('profiles.restricted.label') },
    { value: 'hardened', label: t('profiles.hardened.label') }
  ] as const
  const profileDescriptions = {
    privileged: t('profiles.privileged.description'),
    restricted: t('profiles.restricted.description'),
    hardened: t('profiles.hardened.description')
  }
  const cgroupnsModes = [
    { value: 'private', label: t('cgroupns.private') },
    { value: 'host', label: t('cgroupns.host') }
  ] as const
  const cgroupnsDescriptions = {
    private: t('cgroupns.privateDescription'),
    host: t('cgroupns.hostDescription')
  }
  return (
    <SettingsSection
      icon={<IconShieldLock />}
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('profile')}
        modified={!loading && settings.profile !== savedSettings.profile}
        controlId='runtime-container-profile'
        description={profileDescriptions[settings.profile]}
      >
        {loading ? (
          <SegmentedControlPlaceholder options={profiles} />
        ) : (
          <SegmentedControl
            aria-label={t('profile')}
            value={settings.profile}
            options={profiles}
            disabled={disabled}
            onValueChange={profile => onChange({ ...settings, profile })}
          />
        )}
      </SettingsField>
      <SettingsField
        label={t('cgroupns.label')}
        modified={!loading && settings.cgroupnsMode !== savedSettings.cgroupnsMode}
        controlId='runtime-cgroupns-mode'
        description={cgroupnsDescriptions[settings.cgroupnsMode]}
      >
        {loading ? (
          <SegmentedControlPlaceholder options={cgroupnsModes} />
        ) : (
          <SegmentedControl
            aria-label={t('cgroupns.label')}
            value={settings.cgroupnsMode}
            options={cgroupnsModes}
            disabled={disabled}
            onValueChange={cgroupnsMode => onChange({ ...settings, cgroupnsMode })}
          />
        )}
      </SettingsField>
      <SettingsItem
        description={t.rich('applyHint', {
          link: chunks => (
            <Link
              className='text-primary underline-offset-2 hover:underline'
              href={securityAuditHref}
            >
              {chunks}
            </Link>
          )
        })}
      />
    </SettingsSection>
  )
}
