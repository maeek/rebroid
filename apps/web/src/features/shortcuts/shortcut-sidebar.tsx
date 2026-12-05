'use client'

import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { IconBookmarks, IconLayoutSidebarRightCollapse, IconLayoutSidebarRightExpand, IconX } from '@tabler/icons-react'
import { usePathname } from 'next/navigation'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'
import { RowActionButton } from '@/components/ui/row-actions'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { parseSidebarCollapsed, shortcutsCollapsedCookie } from '@/shared/model/settings/sidebar-preference'
import styles from './shortcut-sidebar.module.css'

const HeaderSlot = createContext<HTMLDivElement | null | undefined>(undefined)

export function ShortcutHeaderAction({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot)
  if (slot === undefined) return children
  return slot && createPortal(children, slot)
}

export function ShortcutSidebar({ children, initialCollapsed }: { children: ReactNode; initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [open, setOpen] = useState(false)
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  const body = <HeaderSlot.Provider value={headerSlot}>{children}</HeaderSlot.Provider>
  const pathname = usePathname()
  const isDesktop = useDesktopViewport()
  const contentId = useId()
  // The mobile drawer and desktop rail have different parents in the shell.
  useEffect(() => {
    const preference = document.cookie.split('; ').find(cookie => cookie.startsWith(shortcutsCollapsedCookie + '='))
    if (preference) setCollapsed(parseSidebarCollapsed(preference.split('=')[1]))
  }, [])
  useEffect(() => setOpen(false), [pathname])
  if (isDesktop === false) {
    return (
      <Drawer
        open={open}
        onOpenChange={setOpen}
      >
        <DrawerTrigger className='flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-control text-xs font-medium text-foreground-muted focus-visible:outline-ring data-[popup-open]:text-primary'>
          <span className='grid h-6 w-10 place-items-center'>
            <IconBookmarks
              aria-hidden
              className='size-5'
            />
          </span>
          Shortcuts
        </DrawerTrigger>
        <DrawerContent className='max-h-[85dvh] border-0 bg-surface-navigation'>
          <div className='group flex items-center justify-between px-5 pb-2'>
            <DrawerTitle className='me-auto group-has-[[data-shortcut-selection]]:sr-only'>My shortcuts</DrawerTitle>
            <div
              ref={setHeaderSlot}
              className='has-[[data-shortcut-selection]]:flex-1'
            />
            <Button
              size='icon-md'
              variant='ghost'
              className='group-has-[[data-shortcut-selection]]:hidden'
              aria-label='Close shortcuts'
              onClick={() => setOpen(false)}
            >
              <IconX aria-hidden />
            </Button>
          </div>
          <div className='min-h-0 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]'>
            {body}
          </div>
        </DrawerContent>
      </Drawer>
    )
  }
  const label = collapsed ? 'Show shortcuts' : 'Hide shortcuts'
  const ToggleIcon = collapsed ? IconLayoutSidebarRightExpand : IconLayoutSidebarRightCollapse
  return (
    <aside
      className={styles.rail}
      data-collapsed={collapsed}
      aria-label='My shortcuts'
    >
      <div className={'group ' + styles.header}>
        {!collapsed && (
          <h2 className='me-auto font-medium group-has-[[data-shortcut-selection]]:sr-only'>My shortcuts</h2>
        )}
        <div
          ref={setHeaderSlot}
          className='has-[[data-shortcut-selection]]:flex-1'
          hidden={collapsed}
        />
        <RowActionButton
          size='icon-md'
          label={label}
          aria-expanded={!collapsed}
          aria-controls={contentId}
          onClick={() => {
            const next = !collapsed
            setCollapsed(next)
            const secure = window.location.protocol === 'https:' ? '; Secure' : ''
            document.cookie = `${shortcutsCollapsedCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
          }}
        >
          <ToggleIcon
            aria-hidden
            className='size-5'
          />
        </RowActionButton>
      </div>
      <div
        id={contentId}
        hidden={collapsed}
        className={styles.body}
      >
        {body}
      </div>
    </aside>
  )
}
