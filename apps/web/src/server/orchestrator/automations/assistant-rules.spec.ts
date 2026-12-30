import { beforeEach, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { assertAssistantMay, assertAssistantStep, assistantMay, assistantMayUseStep } from './assistant-rules'
import type { AssistantAction } from '@/shared/model/settings/assistant-actions'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))

const block = (...actions: AssistantAction[]) =>
  vi.mocked(readAccessRules).mockReturnValue({
    ...defaultAccessRules,
    assistantActions: {
      ...defaultAccessRules.assistantActions,
      ...Object.fromEntries(actions.map(action => [action, false]))
    }
  })
const forceOff = { uses: 'machine.forceOff', with: {} }

beforeEach(() => {
  block()
})

it('allows everything until an administrator blocks it', () => {
  expect(() => assertAssistantStep(['machines:control'], forceOff)).not.toThrow()
  expect(assistantMay(['machines:control'], 'saveWorkflows')).toBe(true)
})

it('keeps a blocked action from assistants alone', () => {
  block('stopMachines', 'runWorkflows')
  expect(() => assertAssistantStep(['machines:control'], forceOff)).toThrow(
    'The administrator does not let AI assistants stop, restart or pause machines.'
  )
  expect(assistantMayUseStep(['machines:control'], 'machine.forceOff')).toBe(false)
  expect(assistantMayUseStep(['machines:control'], 'machine.start')).toBe(true)
  expect(() => assertAssistantMay(['machines:control'], 'runWorkflows')).toThrow('run or schedule')
  for (const scopes of [undefined, ['runs:start'] as const]) {
    expect(() => assertAssistantStep(scopes, forceOff)).not.toThrow()
    expect(() => assertAssistantMay(scopes, 'runWorkflows')).not.toThrow()
  }
})
