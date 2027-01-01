import { beforeEach, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { assertAssistantMay, assertAssistantStep, assistantMayUseStep } from './assistant-rules'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))

const block = (...rules: AssistantRuleId[]) =>
  vi.mocked(readAccessRules).mockReturnValue({
    ...defaultAccessRules,
    assistantRules: { ...defaultAccessRules.assistantRules, ...Object.fromEntries(rules.map(rule => [rule, false])) }
  })
const forceOff = { uses: 'machine.forceOff', with: {} }

beforeEach(() => {
  block()
})

it('keeps a blocked action from assistants alone', () => {
  block('vm.forceOff', 'workflow.run')
  expect(() => assertAssistantStep(['machines:control'], forceOff, 'virtual-machine')).toThrow(
    'The administrator does not let AI assistants force off or reset virtual machines (vm.forceOff).'
  )
  expect(assistantMayUseStep(['machines:control'], 'machine.forceOff', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(['machines:control'], 'machine.start', 'virtual-machine')).toBe(true)
  expect(() => assertAssistantMay(['machines:control'], 'workflow.run')).toThrow('run or cancel')
  for (const scopes of [undefined, ['runs:start'] as const]) {
    expect(() => assertAssistantStep(scopes, forceOff, 'virtual-machine')).not.toThrow()
    expect(() => assertAssistantMay(scopes, 'workflow.run')).not.toThrow()
  }
})

it('allows nothing on a kind of machine that assistants may not see', () => {
  block('vm.read')
  expect(assistantMayUseStep(['machines:control'], 'machine.start', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(['machines:control'], 'flow.wait', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(['machines:control'], 'machine.start', 'container-workspace')).toBe(true)
})
