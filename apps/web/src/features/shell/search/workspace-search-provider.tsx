'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { IconAdjustments, IconBook, IconCalendarTime, IconHistory, IconShield, IconWebhook } from '@tabler/icons-react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/ui/dialog'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { CollapsedShortcutsTarget, WorkspaceHeaderContext } from '@/shared/ui/workspace-search/header-slot'
import {
  DrawerSearchContext,
  WorkspaceSearchContext,
  type LocalSearchItem,
  searchCategories,
  type RegisteredScope,
  type SearchCategory,
  type WorkspaceSearchSession
} from '@/shared/ui/workspace-search/search-context'
import { administrationSections, workspaceDestinations } from '../components/protected-navigation-config'
import { useNavigationLabels } from '../components/use-navigation-labels'
import { WorkspaceSearchPopup } from './workspace-search-dialog'
import type { ShellUser } from '@/shared/contracts/shell-user'

/** Headings and in-page links, with the search category whose translated name a title matches, for its icon. */
function pageSections(details: {
  onThisPage: string
  pageSection: string
  categoryOf: (title: string) => SearchCategory | undefined
}): LocalSearchItem[] {
  const main = document.querySelector('main') ?? document.body
  return Array.from(main.querySelectorAll<HTMLElement>('h2,h3,nav a[href]')).flatMap<LocalSearchItem>((node, index) => {
    const title = node.textContent?.trim()
    if (!title || !node.getClientRects().length || node.closest('[role="dialog"],[aria-hidden="true"]')) return []
    if (node instanceof HTMLAnchorElement) {
      if (node.origin !== location.origin || node.pathname.startsWith('/api/')) return []
      return [
        {
          key: node.href,
          title,
          detail: details.onThisPage,
          navigation: 'section',
          category: details.categoryOf(title),
          href: node.pathname + node.search + node.hash
        }
      ]
    }
    return [
      {
        key: 'section-' + index,
        title,
        detail: details.pageSection,
        navigation: 'section',
        category: details.categoryOf(title),
        open: () => {
          node.tabIndex = -1
          node.focus({ preventScroll: true })
          node.scrollIntoView({ block: 'center' })
        }
      }
    ]
  })
}

export function WorkspaceSearchProvider({ children, user }: { children: ReactNode; user: ShellUser }) {
  const t = useTranslations('shell.search')
  const categoryName = useTranslations('shell.search.categories')
  const labels = useNavigationLabels()
  const pathname = usePathname()
  const { isFeatureEnabled } = useFeatureFlags()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [shortcutHost, setShortcutHost] = useState<HTMLDivElement | null>(null)
  const [header, setHeader] = useState<HTMLElement | null>()
  const [headerSlots] = useState(() => new Set<HTMLElement>())
  const mountHeader = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return
      headerSlots.add(node)
      const update = () =>
        setHeader(Array.from(headerSlots).find(slot => slot.isConnected && slot.getClientRects().length > 0) ?? null)
      update()
      const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
      observer?.observe(node)
      return () => {
        observer?.disconnect()
        headerSlots.delete(node)
        update()
      }
    },
    [headerSlots]
  )
  const [scopes, setScopes] = useState<RegisteredScope[]>([])
  const [session, setSession] = useState<WorkspaceSearchSession | null>(null)
  const [gridReaders] = useState(() => new Map<RegisteredScope['anchor'], (q: string) => LocalSearchItem[]>())
  const register = useCallback((scope: RegisteredScope) => {
    if (scope.anchor.current?.closest('[role="dialog"]')) return () => undefined
    setScopes(current => [...current, scope])
    return () => setScopes(current => current.filter(item => item !== scope))
  }, [])
  const currentSession = session?.pathname === pathname ? session : null
  const { payload, onOpenChangeComplete } = useDialogPayload(currentSession)
  const snapshot = useCallback(
    (anchor?: RegisteredScope['anchor']) => {
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const available = scopes.filter(
        item =>
          item.anchor.current?.isConnected && !item.anchor.current.closest('[hidden],[inert],[aria-hidden="true"]')
      )
      const selected =
        available.find(item => item.anchor === anchor) ??
        available.find(item => item.anchor.current?.closest('[data-search-workspace]')?.contains(opener)) ??
        available[0]
      const label = document.querySelector('main h1')?.textContent?.trim() || t('thisPage')
      const pageScopes = available.map(entry => ({
        ...entry.read(),
        items: (query: string) => {
          if (!entry.anchor.current?.isConnected) return []
          return (entry.read().items ?? gridReaders.get(entry.anchor))?.(query) ?? []
        }
      }))
      return {
        pathname,
        opener,
        sections: pageScopes.length
          ? []
          : pageSections({
              onThisPage: t('onThisPage'),
              pageSection: t('pageSection'),
              categoryOf: title => searchCategories.find(category => categoryName(category) === title)
            }),
        scopes: pageScopes.length ? pageScopes : [{ label, value: '' }],
        initialScope: selected ? available.indexOf(selected) : 0
      }
    },
    [categoryName, gridReaders, pathname, scopes, t]
  )

  const open = useCallback(
    (anchor?: RegisteredScope['anchor']) => setSession(payload?.pathname === pathname ? payload : snapshot(anchor)),
    [pathname, payload, snapshot]
  )

  useEffect(() => {
    const otherDialogOpen = () =>
      document.querySelector(
        '[role="dialog"][data-open], [aria-modal="true"]:not([data-workspace-search-palette][data-closed])'
      )
    const shortcut = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 'k' ||
        event.isComposing ||
        event.repeat
      )
        return
      if (!currentSession && otherDialogOpen()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (currentSession) setSession(null)
      else open()
    }
    const fromViewer = (event: Event) => {
      if (!currentSession && otherDialogOpen()) return
      event.preventDefault()
      const repeated = event instanceof CustomEvent && event.detail === true
      if (repeated) return
      if (currentSession) setSession(null)
      else open()
    }
    window.addEventListener('keydown', shortcut, true)
    window.addEventListener('rebroid-open-workspace-search', fromViewer)
    return () => {
      window.removeEventListener('keydown', shortcut, true)
      window.removeEventListener('rebroid-open-workspace-search', fromViewer)
    }
  }, [open, currentSession])
  // Discard the old session when a navigation leaves its route, including browser Back.
  const [previous, setPrevious] = useState(pathname)
  if (previous !== pathname) {
    setPrevious(pathname)
    if (session) setSession(null)
    if (payload) onOpenChangeComplete(false)
  }
  const context = useMemo(
    () => ({ register, gridReaders, host, primary: scopes[0], open }),
    [register, gridReaders, host, scopes, open]
  )
  const destinations = workspaceDestinations(user, isFeatureEnabled('feature.workflows'), labels)
  const pages: LocalSearchItem[] = [
    ...destinations,
    ...administrationSections(user, isFeatureEnabled, labels).flatMap(group => group.items),
    { name: labels.page('generalPreferences'), Icon: IconAdjustments, href: '/preferences/general' },
    { name: labels.page('accountSecurity'), Icon: IconShield, href: '/preferences/security' },
    { name: labels.page('apiReference'), Icon: IconBook, href: '/help/api' },
    ...(destinations.some(item => item.href === '/automations')
      ? [
          { name: labels.page('schedules'), Icon: IconCalendarTime, href: '/automations/triggers' },
          { name: labels.page('webhooks'), Icon: IconWebhook, href: '/automations/webhooks' },
          { name: labels.page('runHistory'), Icon: IconHistory, href: '/automations/runs' }
        ]
      : [])
  ].map(item => ({
    key: item.href,
    title: item.name,
    Icon: item.Icon,
    detail: t('page'),
    navigation: 'page' as const,
    href: item.href
  }))
  const headerControls = useMemo(
    () => ({ mount: mountHeader, header, setFilterHost: setHost, setShortcutHost }),
    [header, mountHeader]
  )
  const drawerSearch = { snapshot, pages }
  return (
    <WorkspaceSearchContext.Provider value={context}>
      <CollapsedShortcutsTarget.Provider value={shortcutHost}>
        <WorkspaceHeaderContext.Provider value={headerControls}>
          <DrawerSearchContext.Provider value={drawerSearch}>{children}</DrawerSearchContext.Provider>
          <Dialog
            key={pathname}
            open={Boolean(currentSession)}
            onOpenChange={next => {
              if (!next) setSession(null)
            }}
            onOpenChangeComplete={onOpenChangeComplete}
          >
            {payload && payload.pathname === pathname && (
              <WorkspaceSearchPopup
                scopes={payload.scopes}
                initialScope={payload.initialScope}
                opener={payload.opener}
                sections={payload.sections}
                pages={pages}
                pathname={pathname}
                onClose={() => setSession(null)}
              />
            )}
          </Dialog>
        </WorkspaceHeaderContext.Provider>
      </CollapsedShortcutsTarget.Provider>
    </WorkspaceSearchContext.Provider>
  )
}
