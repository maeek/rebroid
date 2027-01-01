'use client'

import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import { IconBookmarks, IconLayoutSidebarRightCollapse, IconLayoutSidebarRightExpand, IconX } from '@tabler/icons-react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { RowActionButton } from '@/components/ui/row-actions'
import { WorkspaceSearchContent } from '@/features/shell/search/workspace-search-dialog'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { useValueChange } from '@/hooks/use-value-change'
import { cn } from '@/lib/utils'
import { shortcutsCollapsedCookie } from '@/shared/model/settings/sidebar-preference'
import { destinationClassName, MobileNavigationLabel } from '@/shared/ui/page/mobile-navigation-label'
import { ShortcutsTrigger } from '@/shared/ui/page/shortcuts-trigger'
import { CollapsedShortcutsTarget, WorkspaceHeaderContext } from '@/shared/ui/workspace-search/header-slot'
import { DrawerSearchContext, type WorkspaceSearchSession } from '@/shared/ui/workspace-search/search-context'
import styles from './shortcut-sidebar.module.css'
import motion from '@/features/shell/search/workspace-search-motion.module.css'

const HeaderSlot = createContext<HTMLDivElement | null | undefined>(undefined)

export function ShortcutHeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot)
  if (slot === undefined) return children
  return slot && createPortal(children, slot)
}

/** Where the focus goes back to: the tab, or More while the tools of a page have its place. */
const shortcutsOpener = () =>
  (document.querySelector("[data-mobile-chrome-takeover='page']") &&
    document.querySelector<HTMLElement>('[data-more-trigger]')) ??
  true

export function ShortcutSidebar({ children, initialCollapsed }: { children: ReactNode; initialCollapsed: boolean }) {
  const t = useTranslations('shortcuts.sidebar')
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [open, setOpen] = useState(false)
  const search = useContext(DrawerSearchContext)
  const [session, setSession] = useState<WorkspaceSearchSession | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  const body = <HeaderSlot.Provider value={headerSlot}>{children}</HeaderSlot.Provider>
  const pathname = usePathname()
  const isDesktop = useDesktopViewport()
  const contentId = useId()
  const trigger = useContext(ShortcutsTrigger)
  // A streamed sidebar can hydrate after the header has already registered its portal.
  const headerTarget = useContext(CollapsedShortcutsTarget)
  const shortcutHost = isDesktop ? headerTarget : null
  // Until the page header has registered (or reported none), CSS lays out as if the toggle already sits there.
  const headerHosts = useContext(WorkspaceHeaderContext)
  const pending = !shortcutHost && headerHosts !== null && headerHosts.header !== null
  const [animateRail, setAnimateRail] = useState(false)
  useValueChange([pathname], () => setOpen(false))
  if (isDesktop === false) {
    return (
      <Drawer
        open={open}
        onOpenChange={next => {
          if (next) setSession(search?.snapshot() ?? null)
          setOpen(next)
        }}
      >
        <DrawerTrigger
          ref={trigger}
          className={destinationClassName}
        >
          <MobileNavigationLabel
            icon={IconBookmarks}
            label={t('mobileLabel')}
          />
        </DrawerTrigger>
        <DrawerContent
          backdropClassName={motion.backdrop}
          finalFocus={shortcutsOpener}
          className={cn(
            motion.drawer,
            'max-h-[85dvh] border-0 bg-surface-navigation',
            session && search && 'h-[min(26rem,75dvh)]'
          )}
        >
          <div className='group flex items-center justify-between px-5 pb-2'>
            <DrawerTitle className='me-auto group-has-[[data-shortcut-selection]]:sr-only'>{t('title')}</DrawerTitle>
            <div
              ref={setHeaderSlot}
              className='has-[[data-shortcut-selection]]:flex-1'
            />
            <Button
              size='icon-header'
              variant='ghost'
              className='group-has-[[data-shortcut-selection]]:hidden'
              aria-label={t('close')}
              onClick={() => setOpen(false)}
            >
              <IconX aria-hidden />
            </Button>
          </div>
          <div className='flex min-h-0 flex-col overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]'>
            {session && search ? (
              <WorkspaceSearchContent
                {...session}
                pages={search.pages}
                input={searchInput}
                shortcuts={children ? body : <p className='text-sm text-foreground-muted'>{t('empty')}</p>}
                onClose={() => setOpen(false)}
              />
            ) : (
              body
            )}
          </div>
        </DrawerContent>
      </Drawer>
    )
  }
  if (!children) return null
  const label = collapsed ? t('show') : t('hide')
  const ToggleIcon = collapsed ? IconLayoutSidebarRightExpand : IconLayoutSidebarRightCollapse
  const toggle = (
    <RowActionButton
      size='icon-header'
      label={label}
      className={shortcutHost ? 'rounded-full bg-surface-band' : undefined}
      aria-expanded={!collapsed}
      aria-controls={contentId}
      onClick={() => {
        const next = !collapsed
        setAnimateRail(true)
        setCollapsed(next)
        const secure = window.location.protocol === 'https:' ? '; Secure' : ''
        document.cookie = `${shortcutsCollapsedCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
      }}
    >
      <ToggleIcon aria-hidden />
    </RowActionButton>
  )
  return (
    <>
      {shortcutHost && createPortal(toggle, shortcutHost)}
      <aside
        data-slot='shortcut-rail'
        className={styles.rail}
        data-collapsed={collapsed}
        data-header-toggle={shortcutHost ? '' : undefined}
        data-pending={pending || undefined}
        data-motion={animateRail || undefined}
        hidden={collapsed && Boolean(shortcutHost)}
        aria-label={t('title')}
      >
        <div className={'group ' + styles.header}>
          <h2
            className='me-auto font-medium group-has-[[data-shortcut-selection]]:sr-only'
            hidden={collapsed}
          >
            {t('title')}
          </h2>
          <div
            ref={setHeaderSlot}
            className='has-[[data-shortcut-selection]]:flex-1'
            hidden={collapsed}
          />
          {!shortcutHost && toggle}
        </div>
        <div
          id={contentId}
          hidden={collapsed}
          className={styles.body}
        >
          {body}
        </div>
      </aside>
    </>
  )
}
