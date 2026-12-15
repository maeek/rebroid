'use client'

import { IconDownload, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { NavigationHint } from '../components/navigation-hint'
import { variantStyles } from '../components/protected-navigation-config'
import { usePwaInstall } from './pwa-install-prompt'

/**
 * A quiet offer to install Rebroid, shown only while the browser has an install prompt ready. It renders nothing
 * where browsers never offer one, such as Firefox on desktop, and stays hidden once installed or dismissed.
 */
export const InstallAppItem = ({
  variant,
  className
}: {
  variant: 'sidebar' | 'rail' | 'drawer'
  className?: string
}) => {
  const t = useTranslations('shell.install')
  const installLabel = t('action')
  const { available, install, dismiss } = usePwaInstall()
  if (!available) return null

  if (variant === 'rail') {
    return (
      <NavigationHint label={installLabel}>
        <button
          type='button'
          aria-label={installLabel}
          className={cn(variantStyles.rail.item, 'text-foreground-muted hover:text-foreground', className)}
          onClick={() => void install()}
        >
          <IconDownload
            aria-hidden='true'
            className={variantStyles.rail.icon}
          />
        </button>
      </NavigationHint>
    )
  }

  const styles = variantStyles[variant]
  return (
    <div
      data-slot='install-app'
      className={cn('flex min-w-0 items-center gap-1', className)}
    >
      <button
        type='button'
        className={cn(styles.item, focusRingClassName, 'min-w-0 flex-1 text-left text-foreground-muted')}
        onClick={() => void install()}
      >
        <span className={styles.iconWrap}>
          <IconDownload
            aria-hidden='true'
            className={styles.icon}
          />
        </span>
        <span className={cn(styles.label, 'truncate')}>{installLabel}</span>
      </button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        className={cn('text-foreground-muted', variant === 'drawer' && 'size-11')}
        aria-label={t('dismiss')}
        onClick={dismiss}
      >
        <IconX aria-hidden='true' />
      </Button>
    </div>
  )
}
