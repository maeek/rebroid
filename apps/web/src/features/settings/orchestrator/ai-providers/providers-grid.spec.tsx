import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createProviderDraft } from './provider-form-model'
import { ProvidersGrid } from './providers-grid'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

vi.mock('@/server/orchestrator/settings/actions', () => ({
  checkAutomationAiProviderHealthAction: vi.fn(() => new Promise(() => undefined))
}))

const provider = (id: string, label: string): AutomationAiProvider => ({
  ...createProviderDraft('ollama'),
  id,
  label
})

const providers = [provider('alpha', 'Alpha'), provider('bravo', 'Bravo'), provider('charlie', 'Charlie')]

const renderGrid = (selected: string[], busyId: string | null = null) => {
  const handlers = { onSetEnabled: vi.fn(), onDelete: vi.fn() }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProvidersGrid
        providers={providers}
        busyId={busyId}
        onEdit={vi.fn()}
        {...handlers}
      />
    </QueryClientProvider>
  )
  for (const label of selected)
    fireEvent.click(within(screen.getByRole('row', { name: new RegExp(label) })).getByRole('checkbox'))
  return handlers
}

const openRowMenu = async (label: string) => {
  const row = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(label))
  if (!row) throw new Error(`Row ${label} not found`)
  fireEvent.contextMenu(row)
  return screen.findByRole('menu')
}

describe('ProvidersGrid row context menu', () => {
  it('offers bulk actions for a selected row in a multi-row selection', async () => {
    const handlers = renderGrid(['Alpha', 'Bravo'])
    const selected = providers.slice(0, 2)
    const menu = await openRowMenu('Alpha')

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Enable selected (2)' }))
    expect(handlers.onSetEnabled).toHaveBeenLastCalledWith(selected, true, expect.any(Function))

    fireEvent.click(within(await openRowMenu('Bravo')).getByRole('menuitem', { name: 'Disable selected (2)' }))
    expect(handlers.onSetEnabled).toHaveBeenLastCalledWith(selected, false, expect.any(Function))

    fireEvent.click(within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Delete selected (2)' }))
    expect(handlers.onDelete).toHaveBeenCalledExactlyOnceWith(selected)
  })

  it('hides bulk actions outside a multi-row selection', async () => {
    renderGrid(['Alpha', 'Bravo'])
    let menu = await openRowMenu('Alpha')
    expect(within(menu).getByRole('menuitem', { name: 'Delete selected (2)' })).toBeVisible()
    fireEvent.keyDown(menu, { key: 'Escape' })

    // Its menu selects a row in place of the others.
    menu = await openRowMenu('Charlie')
    expect(within(menu).queryByRole('menuitem', { name: /selected/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeVisible()
  })

  it('turns one provider on or off', async () => {
    const handlers = renderGrid([])
    const [alpha] = providers
    fireEvent.click(
      within(await openRowMenu('Alpha')).getByRole('menuitem', { name: alpha.enabled ? 'Disable' : 'Enable' })
    )
    expect(handlers.onSetEnabled).toHaveBeenCalledExactlyOnceWith([alpha], !alpha.enabled, expect.any(Function))
  })

  it('hides bulk actions for a single selected row', async () => {
    renderGrid(['Alpha'])
    expect(within(await openRowMenu('Alpha')).queryByRole('menuitem', { name: /selected/ })).toBeNull()
  })

  it('disables bulk actions while a bulk change is running', async () => {
    const handlers = renderGrid(['Alpha', 'Bravo'], 'bulk')
    const deleteSelected = within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Delete selected (2)' })
    expect(deleteSelected).toHaveAttribute('data-disabled')
    fireEvent.click(deleteSelected)
    expect(handlers.onDelete).not.toHaveBeenCalled()
  })
})
