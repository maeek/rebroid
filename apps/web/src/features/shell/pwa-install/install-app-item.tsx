'use client'

import { IconDownload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { NavigationOffer } from '../components/navigation-offer'
import { usePwaInstall } from './pwa-install-prompt'
import type { NavigationVariant } from '../components/protected-navigation-config'

/**
 * A quiet offer to install Rebroid, shown only while the browser has an install prompt ready. It renders nothing
 * where browsers never offer one, such as Firefox on desktop, and stays hidden once installed or dismissed.
 */
export const InstallAppItem = ({ variant, className }: { variant: NavigationVariant; className?: string }) => {
  const t = useTranslations('shell.install')
  const { available, install, dismiss } = usePwaInstall()
  if (!available) return null

  return (
    <NavigationOffer
      slot='install-app'
      variant={variant}
      className={className}
      label={t('action')}
      Icon={IconDownload}
      dismissLabel={t('dismiss')}
      onDismiss={dismiss}
      control={props => (
        <button
          {...props}
          type='button'
          onClick={() => void install()}
        />
      )}
    />
  )
}
