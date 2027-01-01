import { describe, expect, it } from 'vitest'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { normalizeAccessRules } from './access-rules'
import {
  assistantAreas,
  assistantLevelIn,
  assistantPresets,
  assistantRuleIds,
  defaultAssistantRules,
  ruleAllows,
  rulesOfPreset,
  rulesOfStep,
  stepHasRule,
  withAssistantLevel,
  withAssistantRule
} from './assistant-rules'

/** Steps that only wait, log or read the machine, which the rule of the machine covers, and those of the shell lists. */
const withoutOwnRule = [
  'android.listPackages',
  'android.getSetting',
  'android.adbShell',
  'container.exec',
  'container.readLogs',
  'machine.waitForState',
  'machine.readState',
  'flow.wait',
  'flow.stop',
  'flow.fail',
  'debug.log'
]

it('has a rule for each step, or a decision that its machine is enough', () => {
  const steps = Object.keys(automationActionPresentation)
  expect(steps.filter(uses => !stepHasRule(uses)).toSorted()).toEqual(withoutOwnRule.toSorted())
})

it('gives a step the rule of its kind of machine', () => {
  const shutDown = { uses: 'machine.shutdown', with: {} }
  expect(rulesOfStep(shutDown, 'virtual-machine')).toEqual(['vm.read', 'vm.stop'])
  expect(rulesOfStep(shutDown, 'container-workspace')).toEqual(['workspace.read', 'workspace.stop'])
  expect(rulesOfStep({ uses: 'android.installApk', with: {} }, 'external-device')).toEqual([
    'phones.read',
    'phones.apps'
  ])
})

it('needs the rule for deleting files to send one, which can replace another', () => {
  const pushFile = { uses: 'android.pushFile', with: {} }
  expect(rulesOfStep(pushFile, 'device')).toEqual(['android.read', 'android.files', 'android.deleteFiles'])
  expect(rulesOfStep(pushFile, 'external-device')).toEqual(['phones.read', 'phones.files', 'phones.deleteFiles'])
})

it('turns a whole area off with its first rule, and that one on with any other', () => {
  const off = withAssistantRule(defaultAssistantRules, 'vm.read', false)
  expect(assistantRuleIds.filter(id => id.startsWith('vm.') && off[id])).toEqual([])
  const on = withAssistantRule(off, 'vm.start', true)
  expect(on['vm.read']).toBe(true)
  expect(ruleAllows({ ...on, 'vm.read': false }, 'vm.start')).toBe(false)
})

it('names the level of each area after a preset and after each level', () => {
  for (const area of assistantAreas) {
    for (const preset of assistantPresets) expect(assistantLevelIn(area, rulesOfPreset(preset))).not.toBe('custom')
    const standard = withAssistantLevel(area, defaultAssistantRules, 'off')
    expect(assistantLevelIn(area, standard)).toBe('off')
  }
})

describe('stored rules', () => {
  it('keeps what an administrator blocked before the rules had areas', () => {
    const { assistantRules } = normalizeAccessRules({ assistantActions: { startMachines: false, useFiles: false } })
    expect(assistantRules).toMatchObject({
      'vm.start': false,
      'workspace.start': false,
      'android.power': false,
      'phones.files': false,
      'vm.stop': true,
      'docker.read': false
    })
  })

  it('leaves containers to assistants where tokens could use them', () => {
    const { assistantRules } = normalizeAccessRules({ dockerContainers: true, assistantActions: {} })
    expect(assistantRules).toMatchObject({ 'docker.read': true, 'docker.power': true, 'docker.update': false })
  })

  it('opens no rule that came later in an area that an administrator limited', () => {
    const { 'vm.create': _, ...older } = withAssistantRule(defaultAssistantRules, 'vm.delete', false)
    expect(normalizeAccessRules({ assistantRules: older }).assistantRules['vm.create']).toBe(false)
    const { 'vm.create': __, ...open } = defaultAssistantRules
    expect(normalizeAccessRules({ assistantRules: open }).assistantRules['vm.create']).toBe(true)
  })
})
