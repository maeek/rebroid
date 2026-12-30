import { expect, it } from 'vitest'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { actionsOfStep, assistantActions } from './assistant-actions'

/** What using a machine is made of, and what has rules of its own. */
const alwaysAllowed = [
  'android.launchPackage',
  'android.stopPackage',
  'android.viewerCommand',
  'android.key',
  'android.openSystemSettings',
  'android.expandQuickSettings',
  'android.collapsePanels',
  'android.rotateDisplay',
  'android.listPackages',
  'android.getSetting',
  'android.adbShell',
  'container.exec',
  'container.readLogs',
  'machine.waitForState',
  'machine.readState',
  'android.tapText',
  'screen.tap',
  'screen.swipe',
  'android.tap',
  'android.swipe',
  'mouse.click',
  'mouse.scroll',
  'keyboard.press',
  'screen.typeText',
  'clipboard.write',
  'clipboard.read',
  'flow.wait',
  'flow.stop',
  'flow.fail',
  'android.waitForText',
  'android.assertTextExists',
  'android.assertTextMissing',
  'screen.capture',
  'screen.findText',
  'screen.readText',
  'screen.waitForText',
  'screen.tapText',
  'debug.log'
]

it('has an action for each step, or a decision that assistants may always use it', () => {
  const steps = Object.keys(automationActionPresentation)
  const free = steps.filter(uses => actionsOfStep({ uses, with: {} }).length === 0)
  expect(free.toSorted()).toEqual(alwaysAllowed.toSorted())
  const used = new Set(steps.flatMap(uses => actionsOfStep({ uses, with: {} })))
  expect(assistantActions.filter(action => !used.has(action))).toEqual(['runWorkflows', 'saveWorkflows'])
})

it('counts a step that looks with an AI model as one that uses a provider', () => {
  expect(actionsOfStep({ uses: 'screen.tap', with: {} })).toEqual([])
  expect(actionsOfStep({ uses: 'screen.tap', with: { visionModelId: 'a' } })).toEqual(['useAiProviders'])
})
