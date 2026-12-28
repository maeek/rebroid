import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAiModelCatalogSelection } from '@/shared/ui/ai/use-ai-model-catalog-selection'
import { aiRunAction } from './ai-run.action'
import type { AutomationCommand } from '@/shared/contracts/automation'

vi.mock('@/shared/ui/ai/use-ai-model-catalog-selection')

const noModels: ReturnType<typeof useAiModelCatalogSelection> = {
  catalog: [],
  primaryCatalog: [],
  visionCatalog: [],
  selectedProvider: undefined,
  selectedModel: undefined,
  selectedVisionProvider: undefined,
  selectedVisionModel: undefined,
  isLoadingCatalog: false,
  health: null,
  isCheckingHealth: false,
  selectPrimaryModel: vi.fn(),
  setVisionProviderId: vi.fn(),
  setVisionModelId: vi.fn(),
  recheckHealth: vi.fn()
}

const command = (uses: string): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: ['android'],
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
})

describe('AI run capability overrides', () => {
  beforeEach(() => {
    vi.mocked(useAiModelCatalogSelection).mockReturnValue(noModels)
  })

  it('groups the tools by what they do to the device', async () => {
    render(
      <aiRunAction.Editor
        commands={['clipboard.read', 'screen.tap', 'android.deleteFile', 'android.network.resetPolicy'].map(command)}
        input={{ capabilities: [] }}
        uiState={{}}
        patchInput={vi.fn()}
        replaceInput={vi.fn()}
        patchUiState={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('combobox', { name: 'Allowed capabilities' }))
    await screen.findByRole('group', { name: 'Look' })

    for (const [name, tool] of [
      ['Look', /Read clipboard/],
      ['Control the device', /Tap/],
      ['Change files', /Delete/],
      ['Change the network', /network/i]
    ] as const) {
      expect(within(screen.getByRole('group', { name })).getByRole('option', { name: tool })).toBeVisible()
    }
  })

  it('offers reset for an explicit empty override and returns focus to Customize capabilities', () => {
    const Editor = () => {
      const [input, setInput] = useState<Record<string, unknown>>({ capabilities: [] })
      return (
        <aiRunAction.Editor
          commands={[]}
          input={input}
          uiState={{}}
          patchInput={patch => setInput(current => ({ ...current, ...patch }))}
          replaceInput={setInput}
          patchUiState={vi.fn()}
        />
      )
    }

    render(<Editor />)
    const resetName = 'Reset allowed capabilities to defaults'
    expect(screen.getByRole('combobox', { name: 'Allowed capabilities' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: resetName }))

    const customize = screen.getByRole('button', { name: 'Customize capabilities' })
    expect(customize).toHaveFocus()
    expect(screen.queryByRole('button', { name: resetName })).not.toBeInTheDocument()

    fireEvent.click(customize)
    expect(screen.getByRole('button', { name: resetName })).toBeVisible()
  })
})
