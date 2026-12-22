'use client'

import type { ReactNode } from 'react'
import { IconBrandGithub, IconSunMoon } from '@tabler/icons-react'
import Image from 'next/image'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { focusRingClassName } from '@/components/ui/surface'
import { ThemeMenuItems } from '@/components/ui/theme-toggle'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { RebroidIcon } from '@/shared/ui/branding/rebroid-icon'
import styles from '@/shared/ui/branding/rebroid-wordmark.module.css'

export const AuthHeader = ({ originalLogo, actions }: { originalLogo?: boolean; actions?: ReactNode }) => {
  const t = useTranslations('auth.header')
  return (
    <header className='flex min-h-12 items-center justify-between gap-2 py-1'>
      <Link
        href={pagePath('/login')}
        className={cn('touch-control inline-flex h-9 items-center gap-2 rounded-control px-1.5', focusRingClassName)}
      >
        {originalLogo ? (
          <Image
            src='/rebroid-mark.svg'
            alt=''
            width={24}
            height={24}
            className='size-6 shrink-0 brightness-65 saturate-150 dark:filter-none oled:filter-none'
            unoptimized
          />
        ) : (
          <RebroidIcon />
        )}
        <span className={cn(styles.wordmark, 'text-lg font-bold')}>{'Rebroid'}</span>
      </Link>
      <div className='flex items-center gap-1'>
        <Button
          asChild
          variant='ghost'
          size='icon-md'
        >
          <a
            href='https://github.com/maeek/rebroid'
            target='_blank'
            rel='noopener noreferrer'
            aria-label={t('github')}
          >
            <IconBrandGithub className='size-5' />
          </a>
        </Button>
        {actions}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon-md'
              aria-label={t('theme')}
            >
              <IconSunMoon className='size-5' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <ThemeMenuItems />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
