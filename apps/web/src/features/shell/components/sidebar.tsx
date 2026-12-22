'use client'

import { IconLayoutSidebarLeftExpand, IconLayoutSidebarLeftCollapse } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { focusRingClassName } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { RebroidIcon } from '@/shared/ui/branding/rebroid-icon'
import { NavigationControls } from './navigation-controls/navigation-controls'
import { NavigationHint } from './navigation-hint'
import { ProtectedNavigation, type RecentAppsQuery } from './protected-navigation'
import type { ShellUser } from '@/shared/contracts/shell-user'
import styles from '@/shared/ui/branding/rebroid-wordmark.module.css'

const sidebarId = 'desktop-navigation'
const productName = 'Rebroid'

export default function Sidebar({
  initialUser,
  collapsed,
  onToggle,
  recentAppsQuery
}: {
  initialUser: ShellUser
  collapsed: boolean
  onToggle: () => void
  recentAppsQuery: RecentAppsQuery
}) {
  const t = useTranslations('shell.navigation')
  const toggleLabel = collapsed ? t('expandSidebar') : t('collapseSidebar')
  const ToggleIcon = collapsed ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse
  const home = (
    <Link
      href={pagePath('/machines')}
      aria-label={productName}
      className={cn(
        'touch-control inline-flex h-(--page-header-control-size) min-w-0 items-center rounded-control px-1.5',
        focusRingClassName,
        collapsed ? 'w-9 touch:min-w-0 touch:pl-3' : 'max-w-44'
      )}
    >
      <RebroidIcon />
      <span
        aria-hidden={collapsed}
        className={cn(
          styles.wordmark,
          'truncate text-lg font-bold transition-[max-width,margin,opacity] duration-[var(--shell-sidebar-duration)] motion-reduce:transition-none',
          collapsed ? 'max-w-0 opacity-0' : 'ml-2 max-w-32 opacity-100'
        )}
      >
        {productName}
      </span>
    </Link>
  )

  return (
    <aside
      id={sidebarId}
      aria-label={t('primary')}
      className='group/sidebar [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-ring fixed inset-y-[var(--shell-sidebar-inset)] left-[var(--shell-sidebar-inset)] z-40 hidden w-(--shell-sidebar-width) flex-col rounded-panel bg-surface-navigation transition-[width] duration-[var(--shell-sidebar-duration)] ease-out lg:flex motion-reduce:transition-none'
    >
      <div className='relative h-[calc(var(--page-header-control-size)+2*var(--page-header-top-inset))] shrink-0'>
        <div
          className={cn(
            'absolute top-(--page-header-top-inset) flex items-center',
            collapsed ? 'left-3.5 touch:left-2' : 'left-[13px]'
          )}
        >
          {collapsed ? (
            <NavigationHint
              label={productName}
              side='bottom'
            >
              {home}
            </NavigationHint>
          ) : (
            home
          )}
        </div>
        <Tooltip>
          <TooltipTrigger
            asChild
            delay={0}
          >
            <Button
              type='button'
              variant='ghost'
              size='icon-header'
              className={cn(
                'absolute top-[calc(var(--page-header-top-inset)+(var(--page-header-control-size)-var(--page-header-control-visual-size))/2)] right-[13px] transition-[translate,background-color,color,opacity] ease-out [transition-duration:var(--shell-sidebar-duration),150ms,150ms,120ms] motion-reduce:transition-none',
                collapsed &&
                  'translate-x-[35px] text-foreground-muted group-hover/sidebar:opacity-100 focus-visible:opacity-100 touch:translate-x-[37px] precise-pointer:opacity-0'
              )}
              aria-label={toggleLabel}
              aria-controls={sidebarId}
              aria-expanded={!collapsed}
              onClick={onToggle}
            >
              <ToggleIcon aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent
            side='bottom'
            align='end'
            sideOffset={8}
          >
            {toggleLabel}
          </TooltipContent>
        </Tooltip>
      </div>
      <div className='flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-panel'>
        <div className='scrollbar-thin min-h-0 flex-1 overflow-x-hidden overflow-y-auto transform-gpu overscroll-contain'>
          <div className={collapsed ? 'w-16' : 'w-72'}>
            <ProtectedNavigation
              variant={collapsed ? 'rail' : 'sidebar'}
              initialUser={initialUser}
              recentAppsQuery={recentAppsQuery}
            />
          </div>
        </div>
        <NavigationControls
          user={initialUser}
          placement={collapsed ? 'rail' : 'sidebar'}
        />
      </div>
    </aside>
  )
}
