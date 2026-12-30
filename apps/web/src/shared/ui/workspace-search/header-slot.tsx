'use client'

import { createContext, useContext, useId, type ReactNode } from 'react'
import { IconSearch } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ControlGroup } from '@/components/ui/control-group'
import { WorkspaceSearchContext } from './search-context'

const DockContext = createContext(false)
export const CollapsedShortcutsTarget = createContext<HTMLDivElement | null>(null)
export const WorkspaceHeaderContext = createContext<{
  mount: (node: HTMLDivElement | null) => void | (() => void)
  // Undefined before registration, null when every mounted header is hidden.
  header: HTMLElement | null | undefined
  setShortcutHost: (host: HTMLDivElement | null) => void
} | null>(null)

/** Opens the search of the console. Phones have it in the navigation instead. */
export const WorkspaceSearchTrigger = ({ onOpen }: { onOpen: () => void }) => {
  const t = useTranslations('sharedUi.workspaceSearch')
  return (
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
      onClick={onOpen}
    >
      <IconSearch aria-hidden />
    </Button>
  )
}

function WorkspaceSearchControls({ active }: { active: boolean }) {
  const search = useContext(WorkspaceSearchContext)
  const hosts = useContext(WorkspaceHeaderContext)
  if (!search || !hosts) return null
  return (
    <div
      data-workspace-search-controls=''
      className='flex min-h-(--page-header-control-size) shrink-0 items-center gap-1 max-lg:hidden'
    >
      {/* Gives way to the search in the row of the list, on a page about one: see page-toolbar.module.css. */}
      <ControlGroup data-header-search=''>
        <WorkspaceSearchTrigger onOpen={() => search.open()} />
      </ControlGroup>
      <div
        ref={active ? hosts.setShortcutHost : undefined}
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
          className='flex justify-end px-(--page-inline-gutter) pt-(--page-header-top-inset) data-before-registration:has-[~_*_[data-workspace-search-slot]]:hidden max-lg:hidden'
        >
          <WorkspaceSearchControls active />
        </div>
      )}
      {children}
    </DockContext.Provider>
  )
}
