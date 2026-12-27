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

const renderGrid = (selectedIds: Set<string>, busyId: string | null = null) => {
  const handlers = {
    onEnableSelected: vi.fn(),
    onDisableSelected: vi.fn(),
    onDeleteSelected: vi.fn(),
    onSetEnabled: vi.fn(),
    onDelete: vi.fn()
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProvidersGrid
        providers={providers}
        busyId={busyId}
        selectedIds={selectedIds}
        onSelectedIdsChange={vi.fn()}
        onEdit={vi.fn()}
        {...handlers}
      />
    </QueryClientProvider>
  )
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
    const handlers = renderGrid(new Set(['alpha', 'bravo']))
    const menu = await openRowMenu('Alpha')

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Enable selected (2)' }))
    expect(handlers.onEnableSelected).toHaveBeenCalledTimes(1)

    fireEvent.click(within(await openRowMenu('Bravo')).getByRole('menuitem', { name: 'Disable selected (2)' }))
    expect(handlers.onDisableSelected).toHaveBeenCalledTimes(1)

    fireEvent.click(within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Delete selected (2)' }))
    expect(handlers.onDeleteSelected).toHaveBeenCalledTimes(1)
    expect(handlers.onDelete).not.toHaveBeenCalled()
  })

  it('hides bulk actions outside a multi-row selection', async () => {
    renderGrid(new Set(['alpha', 'bravo']))
    let menu = await openRowMenu('Charlie')
    expect(within(menu).queryByRole('menuitem', { name: /selected/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeVisible()
    fireEvent.keyDown(menu, { key: 'Escape' })

    menu = await openRowMenu('Alpha')
    expect(within(menu).getByRole('menuitem', { name: 'Delete selected (2)' })).toBeVisible()
  })

  it('turns one provider on or off', async () => {
    const handlers = renderGrid(new Set())
    const [alpha] = providers
    fireEvent.click(
      within(await openRowMenu('Alpha')).getByRole('menuitem', { name: alpha.enabled ? 'Disable' : 'Enable' })
    )
    expect(handlers.onSetEnabled).toHaveBeenCalledExactlyOnceWith(alpha, !alpha.enabled)
  })

  it('hides bulk actions for a single selected row', async () => {
    renderGrid(new Set(['alpha']))
    expect(within(await openRowMenu('Alpha')).queryByRole('menuitem', { name: /selected/ })).toBeNull()
  })

  it('disables bulk actions while a bulk change is running', async () => {
    const handlers = renderGrid(new Set(['alpha', 'bravo']), 'bulk')
    const deleteSelected = within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Delete selected (2)' })
    expect(deleteSelected).toHaveAttribute('data-disabled')
    fireEvent.click(deleteSelected)
    expect(handlers.onDeleteSelected).not.toHaveBeenCalled()
  })
})
