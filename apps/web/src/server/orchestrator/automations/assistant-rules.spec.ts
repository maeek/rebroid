import { beforeEach, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { assertAssistantMay, assertAssistantStep, assistantMay, assistantMayUseStep } from './assistant-rules'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({ readOwnAssistantLimits: vi.fn() }))

const off = (rules: AssistantRuleId[]) => Object.fromEntries(rules.map(rule => [rule, false]))
const block = (...rules: AssistantRuleId[]) =>
  vi.mocked(readAccessRules).mockReturnValue({
    ...defaultAccessRules,
    assistantRules: { ...defaultAccessRules.assistantRules, ...off(rules) }
  })
/** The limits of `owner` alone. */
const blockOwn = (...rules: AssistantRuleId[]) =>
  vi
    .mocked(readOwnAssistantLimits)
    .mockImplementation(userId =>
      userId === 'owner'
        ? { shell: 'any', assistantRules: { ...unlimitedOwnAssistants.assistantRules, ...off(rules) } }
        : null
    )
const forceOff = { uses: 'machine.forceOff', with: {} }
const assistant = { ownerUserId: 'owner', scopes: ['machines:control'] } as const

beforeEach(() => {
  block()
  vi.mocked(readOwnAssistantLimits).mockReturnValue(null)
})

it('keeps a blocked action from assistants alone', () => {
  block('vm.forceOff', 'workflow.run')
  blockOwn('vm.forceOff', 'vm.start')
  expect(() => assertAssistantStep(assistant, forceOff, 'virtual-machine')).toThrow(
    'The administrator does not let AI assistants force off or reset virtual machines (vm.forceOff).'
  )
  expect(assistantMayUseStep(assistant, 'machine.forceOff', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'machine.shutdown', 'virtual-machine')).toBe(true)
  expect(() => assertAssistantMay(assistant, 'workflow.run')).toThrow('run or cancel')
  for (const scopes of [undefined, ['runs:start'] as const]) {
    const other = { ownerUserId: 'owner', scopes }
    expect(() => assertAssistantStep(other, forceOff, 'virtual-machine')).not.toThrow()
    expect(() => assertAssistantMay(other, 'workflow.run')).not.toThrow()
  }
})

it('allows nothing on a kind of machine that assistants may not see', () => {
  block('vm.read')
  expect(assistantMayUseStep(assistant, 'machine.start', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'flow.wait', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'machine.start', 'container-workspace')).toBe(true)
})

it('takes away what a person blocks for their own assistants, and never adds to what the administrator allows', () => {
  blockOwn('vm.forceOff')
  expect(() => assertAssistantStep(assistant, forceOff, 'virtual-machine')).toThrow(
    'Your own limits do not let your AI assistants force off or reset virtual machines (vm.forceOff).'
  )
  expect(assistantMay({ ...assistant, ownerUserId: 'somebody else' }, 'vm.forceOff')).toBe(true)
  expect(defaultAccessRules.assistantRules['docker.read']).toBe(false)
  expect(assistantMay(assistant, 'docker.read')).toBe(false)
})
