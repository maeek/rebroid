import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAutomationAiDraft } from './use-automation-ai-draft'
import type { DraftAutomationYamlInput } from '@/shared/contracts/automation'

vi.mock('./use-ai-draft-model-selection', () => ({
  useAiDraftModelSelection: () => ({ provider: { id: 'local' }, model: { id: 'small' } })
}))
vi.mock('@/lib/http/bff', () => ({ readBffFailure: () => Promise.resolve({ message: 'Refused' }) }))

afterEach(() => vi.unstubAllGlobals())

it('asks for a draft for the type of the edited workflow', async () => {
  const request = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(() =>
    Promise.resolve(new Response(null, { status: 400 }))
  )
  vi.stubGlobal('fetch', request)
  const { result } = renderHook(() =>
    useAutomationAiDraft({
      commitEditorChange: vi.fn(),
      setBusy: vi.fn(),
      canUseAi: true,
      machineType: 'virtual-machine',
      workflowId: null
    })
  )
  act(() => result.current.setAiDraftPrompt('Start it every morning'))
  await act(() => result.current.draftFromPrompt())
  const input = JSON.parse(request.mock.calls[0][1].body) as DraftAutomationYamlInput
  expect(input).toMatchObject({ prompt: 'Start it every morning', machineType: 'virtual-machine' })
})
