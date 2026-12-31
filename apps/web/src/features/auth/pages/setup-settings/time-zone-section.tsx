'use client'

import { useTranslations } from 'next-intl'
import { useHydrated } from '@/hooks/use-hydrated'
import { CopyBlock } from '@/shared/ui/copy-block'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { isSameClock } from './settings-draft'

/** Shown only when the clock of the server is not the one of the person. The deployment decides it, so it is no setting. */
export const TimeZoneSetupSection = ({ server }: { server: string }) => {
  const t = useTranslations('auth.setupSettings.timeZone')
  const hydrated = useHydrated()
  const browser = hydrated ? Intl.DateTimeFormat().resolvedOptions().timeZone : server
  if (!browser || isSameClock(server, browser)) return null
  return (
    <SettingsSection title={t('title', { server, browser })}>
      <SettingsBlock>
        <CopyBlock
          label={t('line')}
          description={t('description')}
          value={`TZ=${browser}`}
        />
      </SettingsBlock>
    </SettingsSection>
  )
}
