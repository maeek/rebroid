'use client'

import { createContext, useContext, useId, type ReactNode } from 'react'
import { IconSearch } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { WorkspaceSearchContext } from './search-context'

const DockContext = createContext(false)
export const CollapsedShortcutsTarget = createContext<HTMLDivElement | null>(null)
/**
 * A page's filter control, rendered straight into the header until the header registers and the page can portal it
 * there. Server HTML then already has the control in its final place, so nothing shifts when the portal takes over.
 */
export const PendingHeaderFilter = createContext<ReactNode>(null)

export const WorkspaceHeaderContext = createContext<{
  mount: (node: HTMLDivElement | null) => void | (() => void)
  // Undefined before registration, null when every mounted header is hidden.
  header: HTMLElement | null | undefined
  setFilterHost: (host: HTMLDivElement | null) => void
  setShortcutHost: (host: HTMLDivElement | null) => void
} | null>(null)

function WorkspaceSearchControls({ active }: { active: boolean }) {
  const t = useTranslations('sharedUi.workspaceSearch')
  const search = useContext(WorkspaceSearchContext)
  const hosts = useContext(WorkspaceHeaderContext)
  const pendingFilter = useContext(PendingHeaderFilter)
  if (!search || !hosts) return null
  const { setFilterHost, setShortcutHost } = hosts
  return (
    <div
      data-workspace-search-controls=''
      className='flex min-h-(--page-header-control-size) shrink-0 items-center gap-1 max-lg:has-[[data-filter-host]:empty]:hidden'
    >
      {/* Same visual size as the other header controls; on touch the hit area grows to 44px tall. */}
      <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-surface-band [&_button]:h-(--page-header-control-visual-size) [&_button]:min-h-(--page-header-control-visual-size) [&_button]:rounded-full [&_[data-icon-only]]:w-(--page-header-control-visual-size) [&_[data-icon-only]]:min-w-(--page-header-control-visual-size) touch:[&_button]:relative touch:[&_button]:after:absolute touch:[&_button]:after:inset-x-0 touch:[&_button]:after:-inset-y-1 touch:[&_button]:after:content-['']">
        <div
          data-filter-host=''
          ref={active ? setFilterHost : undefined}
          className='empty:hidden'
        >
          {hosts.header === undefined && pendingFilter}
        </div>
        <Button
          type='button'
          variant='ghost'
          size='icon-header'
          className='max-lg:hidden'
          data-workspace-search-trigger=''
          aria-label={t('open')}
          aria-haspopup='dialog'
          aria-keyshortcuts='Meta+K Control+K'
          title={t('openWithShortcut')}
          onClick={() => search.open()}
        >
          <IconSearch aria-hidden />
        </Button>
      </div>
      <div
        ref={active ? setShortcutHost : undefined}
        data-shortcut-host=''
        className='flex items-center empty:hidden'
      />
    </div>
  )
}

export function WorkspaceSearchSlot({ className = 'ms-auto shrink-0' }: { className?: string }) {
  const hosts = useContext(WorkspaceHeaderContext)
  const id = useId()
  const inDock = useContext(DockContext)
  if (!inDock || !hosts) return null
  const { header, mount } = hosts
  const active = header?.id === id
  return (
    <div
      id={id}
      ref={mount}
      className={className}
      data-workspace-search-slot=''
    >
      {(!header || active) && <WorkspaceSearchControls active={active} />}
    </div>
  )
}

export function WorkspaceSearchDock({ children }: { children: ReactNode }) {
  const hosts = useContext(WorkspaceHeaderContext)
  if (!hosts) return children
  return (
    <DockContext.Provider value={true}>
      {!hosts.header && (
        <div
          data-before-registration={hosts.header === undefined ? '' : undefined}
          className='flex justify-end px-(--page-inline-gutter) pt-(--page-header-top-inset) data-before-registration:has-[~_*_[data-workspace-search-slot]]:hidden max-lg:has-[[data-filter-host]:empty]:hidden'
        >
          <WorkspaceSearchControls active />
        </div>
      )}
      {children}
    </DockContext.Provider>
  )
}
