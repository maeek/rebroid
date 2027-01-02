import { beforeEach, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readLimitsOfAssistant } from '@/server/persistence/assistants-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { fullAssistantAccess } from '@/shared/model/settings/assistant-access'
import { assertAssistantMay, assertAssistantStep, assistantMay, assistantMayUseStep } from './assistant-rules'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/assistants-repository', () => ({ readLimitsOfAssistant: vi.fn() }))

const off = (rules: AssistantRuleId[]) => Object.fromEntries(rules.map(rule => [rule, false]))
const block = (...rules: AssistantRuleId[]) =>
  vi.mocked(readAccessRules).mockReturnValue({
    ...defaultAccessRules,
    assistantRules: { ...defaultAccessRules.assistantRules, ...off(rules) }
  })
/** What the owner of the assistants turned off for each of them. */
const blockFor = (blocked: Record<string, AssistantRuleId[]>) =>
  vi.mocked(readLimitsOfAssistant).mockImplementation((ownerId, id) =>
    ownerId === 'owner' && id in blocked
      ? {
          name: id,
          access: { shell: 'any', assistantRules: { ...fullAssistantAccess.assistantRules, ...off(blocked[id]) } }
        }
      : undefined
  )
const forceOff = { uses: 'machine.forceOff', with: {} }
const assistant = { ownerUserId: 'owner', assistant: 'claude' } as const

beforeEach(() => {
  block()
  blockFor({ claude: [], codex: [] })
})

it('keeps a blocked action from assistants alone', () => {
  block('vm.forceOff', 'workflow.run')
  blockFor({ claude: ['vm.forceOff'] })
  expect(() => assertAssistantStep(assistant, forceOff, 'virtual-machine')).toThrow(
    'The administrator does not let AI assistants force off or reset virtual machines (vm.forceOff).'
  )
  expect(assistantMayUseStep(assistant, 'machine.forceOff', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'machine.shutdown', 'virtual-machine')).toBe(true)
  expect(() => assertAssistantMay(assistant, 'workflow.run')).toThrow('run or cancel')
  const person = { ownerUserId: 'owner' }
  expect(() => assertAssistantStep(person, forceOff, 'virtual-machine')).not.toThrow()
  expect(() => assertAssistantMay(person, 'workflow.run')).not.toThrow()
})

it('allows nothing on a kind of machine that assistants may not see', () => {
  block('vm.read')
  expect(assistantMayUseStep(assistant, 'machine.start', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'flow.wait', 'virtual-machine')).toBe(false)
  expect(assistantMayUseStep(assistant, 'machine.start', 'container-workspace')).toBe(true)
})

it('takes away what a person blocks for one assistant, and never adds to what the administrator allows', () => {
  blockFor({ claude: ['vm.forceOff'], codex: [] })
  expect(() => assertAssistantStep(assistant, forceOff, 'virtual-machine')).toThrow(/claude.*\(vm\.forceOff\)/)
  expect(assistantMay({ ...assistant, assistant: 'codex' }, 'vm.forceOff')).toBe(true)
  expect(defaultAccessRules.assistantRules['docker.read']).toBe(false)
  expect(assistantMay(assistant, 'docker.read')).toBe(false)
})

it('holds what several assistants took part in to the limits of each', () => {
  blockFor({ claude: ['vm.forceOff'], codex: ['vm.start'] })
  const both = { ...assistant, assistant: 'claude,codex' }
  expect(assistantMay(both, 'vm.forceOff')).toBe(false)
  expect(assistantMay(both, 'vm.start')).toBe(false)
  expect(assistantMay(both, 'vm.stop')).toBe(true)
})
