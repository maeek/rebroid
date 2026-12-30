'use client'

import { IconCloudDownload } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import { pagePath } from '@/shared/navigation/path'
import { NavigationOffer } from '../components/navigation-offer'
import { handleShellLink, type ShellNavigationHandler } from '../components/shell-navigation-handler'
import { useNewRelease } from './release-notice-context'
import type { NavigationVariant } from '../components/protected-navigation-config'

/** Holds the dismissed version, so that the release after it shows again. */
const dismissedReleaseKey = 'rebroid:dismissed-release'

/** Tells administrators about a newer release of Rebroid. It leads to the Updates page and updates nothing. */
export const NewReleaseItem = ({
  variant,
  className,
  onNavigate
}: {
  variant: NavigationVariant
  className?: string
  onNavigate?: ShellNavigationHandler
}) => {
  const t = useTranslations('shell.release')
  const version = useNewRelease()
  const dismissed = useStoredText(dismissedReleaseKey)
  if (!version || version === dismissed) return null

  const href = pagePath('/admin/system/updates')
  const label = t('action', { version })
  return (
    <NavigationOffer
      slot='new-release'
      variant={variant}
      className={className}
      label={label}
      Icon={IconCloudDownload}
      dismissLabel={t('dismiss')}
      onDismiss={() => storeChoice(dismissedReleaseKey, version)}
      control={props => (
        <Link
          {...props}
          href={href}
          onNavigate={handleShellLink(onNavigate, href, label)}
        />
      )}
    />
  )
}
