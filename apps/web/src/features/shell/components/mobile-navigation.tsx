'use client'

import { useLayoutEffect, useRef, useState, useTransition, type CSSProperties, type ReactNode } from 'react'
import { IconArrowLeft, IconBookmarks, IconChevronRight, IconDots, IconLoader2, IconX } from '@tabler/icons-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { Surface } from '@/components/ui/surface'
import { useBackLayer } from '@/hooks/use-back-layer'
import { useValueChange } from '@/hooks/use-value-change'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { activeNavigationHref, bottomBarNavigation } from '@/shared/navigation/navigation'
import { destinationClassName, MobileNavigationLabel } from '@/shared/ui/page/mobile-navigation-label'
import { ShortcutsTrigger } from '@/shared/ui/page/shortcuts-trigger'
import { InstallAppItem } from '../pwa-install/install-app-item'
import { NewReleaseItem } from '../release-notice/new-release-item'
import navigationStyles from './mobile-navigation.module.css'
import { AccountAvatar } from './navigation-controls/account-details'
import { MobileAccount } from './navigation-controls/mobile-account'
import { NotificationBell, NotificationUnreadDot } from './navigation-controls/notification-bell'
import { navigationPopupPositions } from './navigation-controls/popup-position'
import { ProtectedNavigation, type RecentAppsQuery } from './protected-navigation'
import { variantStyles } from './protected-navigation-config'
import type { ShellUser } from '@/shared/contracts/shell-user'
import type { Route } from 'next'
import styles from '@/shared/ui/branding/rebroid-wordmark.module.css'

const productName = 'Rebroid'

export const MobileNavigation = ({
  user,
  isDesktop,
  shortcuts,
  shortcutsPending = false,
  recentAppsQuery,
  pollNavigation
}: {
  user: ShellUser
  isDesktop: boolean
  recentAppsQuery: RecentAppsQuery
  pollNavigation: boolean
  shortcuts?: ReactNode
  /** Hold the Shortcuts tab's place until the viewport is known, so the other tabs do not slide over. */
  shortcutsPending?: boolean
}) => {
  const t = useTranslations('shell')
  const pageName = useTranslations('shell.navigation.pages')
  const [open, setOpen] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
  const [pendingDestination, setPendingDestination] = useState<string>()
  const [isNavigating, startNavigation] = useTransition()
  const router = useRouter()
  const accountEntry = useRef<HTMLButtonElement>(null)
  const accountBack = useRef<HTMLButtonElement>(null)
  const drawerScroll = useRef<HTMLDivElement>(null)
  const shortcutsTrigger = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(false)
  const pathname = usePathname()
  const { isFeatureEnabled } = useFeatureFlags()
  const destinations = bottomBarNavigation(user, isFeatureEnabled)

  const activeHref = activeNavigationHref(
    pathname,
    destinations.map(item => item.href)
  )
  const activeIndex = destinations.findIndex(item => item.href === activeHref)

  useBackLayer(open && showAccount, () => setShowAccount(false))

  const navigate = (href: Route, label: string) => {
    setPendingDestination(label)
    close()
    afterClosingBackEntry(() => startNavigation(() => router.push(href)))
  }

  const openShortcuts = () => {
    close()
    afterClosingBackEntry(() => shortcutsTrigger.current?.click())
  }

  useValueChange([isDesktop], () => {
    if (isDesktop) setOpen(false)
  })
  useValueChange([pathname], () => setOpen(false))

  useLayoutEffect(() => {
    const scrollRegion = drawerScroll.current
    if (scrollRegion) scrollRegion.scrollTop = 0
    const target = showAccount ? accountBack : accountEntry
    target.current?.focus({ preventScroll: true })
  }, [showAccount])

  return (
    <nav
      data-mobile-shell-chrome
      aria-label={t('navigation.mobile')}
      style={
        {
          '--destination-count': destinations.length + (shortcuts || shortcutsPending ? 2 : 1),
          '--route-index': Math.max(0, activeIndex)
        } as CSSProperties
      }
      className={cn(
        navigationStyles.bar,
        'isolate fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 mx-auto grid min-h-(--mobile-navigation-height) max-w-md auto-cols-fr grid-flow-col gap-1 rounded-overlay bg-surface-floating-control px-1.5 py-1.5 shadow-floating-control supports-backdrop-filter:bg-surface-floating-control/85 supports-backdrop-filter:backdrop-blur-md contrast-more:bg-surface-floating-control lg:hidden'
      )}
    >
      <span
        aria-hidden='true'
        className={navigationStyles.glow}
      />
      {isNavigating && pendingDestination ? (
        <Surface
          level='floating'
          role='status'
          className='pointer-events-none absolute right-0 bottom-full mb-2 flex max-w-full items-center gap-2 px-3 py-2 text-sm'
        >
          <IconLoader2
            aria-hidden='true'
            className='size-4 shrink-0 motion-safe:animate-spin'
          />
          <span className='truncate'>{t('mobile.opening', { destination: pendingDestination })}</span>
        </Surface>
      ) : null}
      {destinations.map(({ href, Icon, title }, index) => {
        const active = index === activeIndex
        const current = pathname === href ? 'page' : 'location'

        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? current : undefined}
            className={destinationClassName}
          >
            <MobileNavigationLabel
              icon={Icon}
              label={pageName(title)}
            />
          </Link>
        )
      })}
      <ShortcutsTrigger value={shortcutsTrigger}>{shortcuts}</ShortcutsTrigger>
      {shortcutsPending && !shortcuts ? (
        <span
          aria-hidden='true'
          className={destinationClassName}
        >
          <MobileNavigationLabel
            icon={IconBookmarks}
            label={t('mobile.shortcuts')}
          />
        </span>
      ) : null}
      <Drawer
        open={open}
        onOpenChange={(nextOpen, event) => {
          if (!nextOpen && event.reason === 'close-watcher' && showAccount) {
            event.cancel()
            setShowAccount(false)
            return
          }
          if (nextOpen) {
            setShowAccount(false)
            if (pollNavigation) void recentAppsQuery.mutate()
          }
          setOpen(nextOpen)
        }}
      >
        <DrawerTrigger
          data-more-trigger
          type='button'
          className={cn(destinationClassName, 'relative')}
        >
          <MobileNavigationLabel
            icon={IconDots}
            label={t('mobile.more')}
          />
          <NotificationUnreadDot
            withJobs={user.isPlatformAdmin}
            className='top-1.5 left-1/2 ms-2.5'
          />
        </DrawerTrigger>
        <DrawerContent className='max-h-[85dvh] border-0 bg-surface-navigation lg:hidden'>
          <div className='flex min-h-0 flex-col'>
            <div className={cn('flex shrink-0 items-center gap-2 pe-2', showAccount ? 'ps-2' : 'ps-5')}>
              {showAccount ? (
                <Button
                  ref={accountBack}
                  type='button'
                  variant='ghost'
                  size='icon-md'
                  className='size-11'
                  aria-label={t('mobile.backToMore')}
                  onClick={() => setShowAccount(false)}
                >
                  <IconArrowLeft
                    className='size-5'
                    aria-hidden='true'
                  />
                </Button>
              ) : null}
              <DrawerTitle
                aria-label={showAccount ? undefined : t('mobile.navigationTitle')}
                className={showAccount ? undefined : styles.wordmark}
              >
                {showAccount ? t('account.title') : productName}
              </DrawerTitle>
              <DrawerDescription className='sr-only'>
                {showAccount ? t('mobile.accountDescription') : t('mobile.navigationDescription')}
              </DrawerDescription>
              <NotificationBell
                withJobs={user.isPlatformAdmin}
                popupPosition={navigationPopupPositions.drawer}
                className='ml-auto size-11'
              />
              <Button
                type='button'
                variant='ghost'
                size='icon-md'
                className='size-11'
                aria-label={t('mobile.close')}
                onClick={close}
              >
                <IconX
                  aria-hidden='true'
                  className='size-5'
                />
              </Button>
            </div>
            <div
              ref={drawerScroll}
              className='scrollbar-thin min-h-0 overflow-y-auto transform-gpu overscroll-contain pb-[env(safe-area-inset-bottom)]'
            >
              <div hidden={showAccount}>
                <div className='px-4 pt-1'>
                  <Button
                    ref={accountEntry}
                    type='button'
                    variant='secondary'
                    className='h-auto min-h-14 w-full justify-start px-2.5 text-left'
                    aria-label={user.name ? t('account.named', { name: user.name }) : t('account.title')}
                    onClick={() => setShowAccount(true)}
                  >
                    <AccountAvatar user={user} />
                    <span className='flex min-w-0 flex-1 flex-col'>
                      {user.name ? <span className='truncate'>{user.name}</span> : null}
                      <span className={cn(user.name && 'text-xs text-foreground-muted')}>{t('account.title')}</span>
                    </span>
                    <IconChevronRight
                      className='size-4 text-foreground-muted'
                      aria-hidden='true'
                    />
                  </Button>
                  {shortcuts ? (
                    <button
                      type='button'
                      className={cn(variantStyles.drawer.item, navigationStyles.shortcuts, 'mt-1 w-full')}
                      onClick={openShortcuts}
                    >
                      <span
                        aria-hidden='true'
                        className={variantStyles.drawer.iconWrap}
                      >
                        <IconBookmarks className={variantStyles.drawer.icon} />
                      </span>
                      <span className={variantStyles.drawer.label}>{t('mobile.shortcuts')}</span>
                    </button>
                  ) : null}
                  <NewReleaseItem
                    variant='drawer'
                    className='mt-1'
                    onNavigate={navigate}
                  />
                  <InstallAppItem
                    variant='drawer'
                    className='mt-1'
                  />
                </div>
                <ProtectedNavigation
                  variant='drawer'
                  recentAppsQuery={recentAppsQuery}
                  onClose={close}
                  initialUser={user}
                  onNavigate={navigate}
                />
              </div>
              {showAccount ? (
                <MobileAccount
                  user={user}
                  pathname={pathname}
                  onNavigate={navigate}
                />
              ) : null}
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </nav>
  )
}
