import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AiDraftDialog } from './automation-editor-dialogs'

it.each([
  { type: 'android', example: /open the app/ },
  { type: 'virtual-machine', example: /restart the machine/ }
] as const)('gives an example that a workflow for $type can do', ({ type, example }) => {
  render(
    <AiDraftDialog
      open
      onOpenChange={vi.fn()}
      type={type}
      busy={false}
      canManageAi={false}
      models={{
        catalog: [
          {
            id: 'local',
            label: 'Local',
            kind: 'ollama',
            models: [{ id: 'small', label: 'Small', enabled: true, roles: ['planner'], defaultFor: [], settings: {} }]
          }
        ],
        status: 'ready',
        providerId: 'local',
        modelId: 'small',
        onSelect: vi.fn()
      }}
      draft={{
        prompt: '',
        onPromptChange: vi.fn(),
        status: 'idle',
        log: [],
        error: null,
        hasResult: false,
        onGenerate: vi.fn(),
        onCancel: vi.fn(),
        onApply: vi.fn()
      }}
      clarification={{ question: null, answer: '', onAnswerChange: vi.fn(), onSubmit: vi.fn() }}
    />
  )
  expect(screen.getByPlaceholderText(example)).toBeVisible()
})
