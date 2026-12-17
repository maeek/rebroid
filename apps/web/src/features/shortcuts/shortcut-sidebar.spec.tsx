import { act } from 'react'
import { within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CollapsedShortcutsTarget } from '@/shared/ui/workspace-search/header-slot'
import { withIntl } from '@/test/intl-provider'
import { ShortcutSidebar } from './shortcut-sidebar'

vi.mock('next/navigation', () => ({ usePathname: () => '/machines' }))

const IntlProvider = withIntl('en')

it.each([true, false])('hydrates a streamed sidebar after the header mounts (collapsed=%s)', async collapsed => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const container = document.createElement('div')
  const host = document.createElement('div')
  const tree = (target: HTMLDivElement | null) => (
    <IntlProvider>
      <TooltipProvider>
        <CollapsedShortcutsTarget.Provider value={target}>
          <ShortcutSidebar initialCollapsed={collapsed}>Saved devices</ShortcutSidebar>
        </CollapsedShortcutsTarget.Provider>
      </TooltipProvider>
    </IntlProvider>
  )
  const errors = vi.fn()
  container.innerHTML = renderToString(tree(null))
  document.body.append(container, host)
  const root = hydrateRoot(container, tree(host), { onRecoverableError: errors })
  try {
    const toggle = await within(host).findByRole('button')
    expect(toggle).toHaveAttribute('aria-expanded', String(!collapsed))
    expect(errors).not.toHaveBeenCalled()
    expect(within(container).getByRole('complementary', { hidden: true }).hidden).toBe(collapsed)
    expect(within(container).queryByRole('button', { hidden: true })).toBeNull()
  } finally {
    act(() => root.unmount())
    container.remove()
    host.remove()
    vi.unstubAllGlobals()
  }
})
