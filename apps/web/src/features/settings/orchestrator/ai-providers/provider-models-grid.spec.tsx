import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createProviderDraft } from './provider-form-model'
import { ProviderModelsGrid } from './provider-models-grid'
import type { ProviderModelRow } from './provider-form-model'
import type { AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

vi.mock('@/server/orchestrator/settings/actions', () => ({
  checkAutomationAiProviderHealthAction: vi.fn(() => new Promise(() => undefined))
}))

const model = (id: string, label: string): AutomationAiProviderModel => ({
  id,
  label,
  roles: ['planner'],
  defaultFor: [],
  settings: {},
  enabled: true
})

const models = [model('alpha', 'Alpha'), model('bravo', 'Bravo'), model('charlie', 'Charlie')]
const provider = { ...createProviderDraft('ollama'), id: 'local', models }
const modelRows: ProviderModelRow[] = models.map((entry, index) => ({ ...entry, rowId: `row-${entry.id}`, index }))

const renderGrid = (disabled = false) => {
  const handlers = {
    onBulkRemoveModels: vi.fn(),
    onBulkUpdateModels: vi.fn(),
    onRemoveModel: vi.fn()
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProviderModelsGrid
        initialProvider={provider}
        modelRows={modelRows}
        onAddModel={vi.fn()}
        onDownloadModel={vi.fn()}
        onUpdateModel={vi.fn()}
        isDownloadingModel={false}
        isLoadingRemoteModels={false}
        modelDownloads={{}}
        remoteModels={[]}
        remoteModelsError={null}
        onLoadRemoteModels={vi.fn()}
        disabled={disabled}
        {...handlers}
      />
    </QueryClientProvider>
  )
  return handlers
}

const findRow = (label: string) => {
  const row = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(label))
  if (!row) throw new Error(`Row ${label} not found`)
  return row
}

const selectRows = (...labels: string[]) => {
  for (const label of labels) {
    fireEvent.click(within(findRow(label)).getByRole('checkbox', { name: 'Select row' }))
  }
}

const openRowMenu = (label: string) => {
  fireEvent.contextMenu(findRow(label))
  return screen.findByRole('menu')
}

describe('ProviderModelsGrid row context menu', () => {
  it('enables and disables a multi-row selection like the selection bar', async () => {
    const handlers = renderGrid()
    selectRows('Alpha', 'Charlie')

    fireEvent.click(within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Enable selected (2)' }))
    expect(handlers.onBulkUpdateModels).toHaveBeenLastCalledWith([0, 2], { enabled: true })
    expect(within(findRow('Alpha')).getByRole('checkbox', { name: 'Select row' })).not.toBeChecked()

    selectRows('Alpha', 'Bravo')
    fireEvent.click(within(await openRowMenu('Bravo')).getByRole('menuitem', { name: 'Disable selected (2)' }))
    expect(handlers.onBulkUpdateModels).toHaveBeenLastCalledWith([0, 1], { enabled: false })
  })

  it('removes a multi-row selection like the selection bar', async () => {
    const handlers = renderGrid()
    selectRows('Alpha', 'Bravo', 'Charlie')

    fireEvent.click(within(await openRowMenu('Bravo')).getByRole('menuitem', { name: 'Remove selected (3)' }))
    expect(handlers.onBulkRemoveModels).toHaveBeenCalledWith([0, 1, 2])
    expect(handlers.onRemoveModel).not.toHaveBeenCalled()
  })

  it('hides bulk actions for unselected rows and single selections', async () => {
    renderGrid()
    selectRows('Alpha')
    let menu = await openRowMenu('Alpha')
    expect(within(menu).queryByRole('menuitem', { name: /selected/ })).toBeNull()
    fireEvent.keyDown(menu, { key: 'Escape' })

    selectRows('Bravo')
    menu = await openRowMenu('Charlie')
    expect(within(menu).queryByRole('menuitem', { name: /selected/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: 'Remove from provider' })).toBeVisible()
  })

  it('disables bulk actions when the grid is disabled', async () => {
    const handlers = renderGrid(true)
    selectRows('Alpha', 'Bravo')
    const removeSelected = within(await openRowMenu('Alpha')).getByRole('menuitem', { name: 'Remove selected (2)' })
    expect(removeSelected).toHaveAttribute('data-disabled')
    fireEvent.click(removeSelected)
    expect(handlers.onBulkRemoveModels).not.toHaveBeenCalled()
  })
})
