import { renderHook } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { withIntl } from '@/test/intl-provider'
import { buildYaml, defaultStep, definitionToForm } from '../editor/builder-utils'
import {
  getAutomationActionDefinition,
  getAutomationActionDefinitions,
  getDefaultActionInput,
  normalizeActionInput,
  summarizeActionInput
} from './action-registry'

const englishActionTranslator = () => renderHook(() => useTranslations('automationActions')).result.current

const knownV1Uses = [
  'ai.run',
  'flow.wait',
  'android.viewerCommand',
  'android.expandQuickSettings',
  'android.collapsePanels',
  'android.openSystemSettings',
  'android.getSetting',
  'android.rotateDisplay',
  'android.tap',
  'screen.tap',
  'android.swipe',
  'screen.swipe',
  'mouse.click',
  'mouse.scroll',
  'keyboard.press',
  'screen.typeText',
  'android.key',
  'android.listPackages',
  'android.launchPackage',
  'clipboard.write',
  'clipboard.read',
  'screen.capture',
  'android.waitForText',
  'android.tapText',
  'android.adbShell',
  'android.pushFile',
  'android.pullFile',
  'android.deleteFile',
  'android.fileExists',
  'android.listFiles',
  'android.network.allowCidr',
  'android.network.removeAllowedCidr',
  'android.network.clearAllowedCidrs',
  'android.network.setRestrictions',
  'android.network.resetPolicy',
  'android.network.setEgressGateway',
  'android.assertTextExists',
  'android.assertTextMissing',
  'assert.fileExists',
  'flow.stop',
  'flow.fail',
  'debug.log',
  'vision.observe',
  'vision.locate',
  'machine.start',
  'machine.waitForState',
  'machine.shutdown',
  'machine.restart',
  'machine.forceOff',
  'machine.createSnapshot',
  'machine.revertSnapshot',
  'machine.deleteSnapshot',
  'machine.pause',
  'machine.resume',
  'machine.reset',
  'machine.readState',
  'screen.findText',
  'screen.readText',
  'screen.waitForText',
  'screen.tapText',
  'android.installApk',
  'android.stopPackage',
  'android.clearPackageData',
  'android.uninstallPackage',
  'container.readLogs',
  'container.exec'
]

describe('automation action registry', () => {
  it.each([
    ['ai.newFile', 'sparkles'],
    ['vision.newFile', 'search'],
    ['android.network.newFile', 'network'],
    ['assert.newFile', 'check'],
    ['flow.newFile', 'route'],
    ['debug.newFile', 'debug'],
    ['screen.newFile', 'click'],
    ['mouse.newFile', 'mouse'],
    ['keyboard.newFile', 'keyboard'],
    ['clipboard.newFile', 'message'],
    ['android.newFile', 'file'],
    ['unknown', 'device']
  ])('chooses the fallback presentation for %s', (uses, iconKey) => {
    expect(getAutomationActionDefinition(uses)).toMatchObject({ uses, iconKey })
  })

  it('defines every V1 action explicitly', () => {
    const registeredUses = new Set(getAutomationActionDefinitions().map(definition => definition.uses))

    expect([...registeredUses].sort()).toEqual([...knownV1Uses].sort())
  })

  it('returns backend-compatible defaults for every action', () => {
    for (const uses of knownV1Uses) {
      const input = getDefaultActionInput(uses)

      expect(input).toEqual(expect.any(Object))
      expect(() => normalizeActionInput(uses, input)).not.toThrow()
    }
  })

  it('summarizes malformed or empty inputs without throwing', () => {
    const t = englishActionTranslator()
    for (const uses of knownV1Uses) {
      expect(() => summarizeActionInput(t, uses, {})).not.toThrow()
      expect(typeof summarizeActionInput(t, uses, {})).toBe('string')
    }
  })

  it('summarizes in the active language with plural forms', () => {
    const t = renderHook(() => useTranslations('automationActions'), { wrapper: withIntl('pl') }).result.current
    expect(summarizeActionInput(t, 'screen.typeText', { text: 'abcde' })).toBe('5 znaków')
    expect(summarizeActionInput(t, 'screen.typeText', { text: 'ab' })).toBe('2 znaki')
    expect(summarizeActionInput(t, 'flow.wait', { durationMs: 1500 })).toBe('Czekaj 1,5 s')
    expect(summarizeActionInput(t, 'debug.log', { message: 'Gotowe' })).toBe('6 znaków')
  })

  it('completes and summarizes the mouse and keyboard steps', () => {
    const t = englishActionTranslator()
    const summary = (uses: string, input: Record<string, unknown>) =>
      summarizeActionInput(t, uses, normalizeActionInput(uses, input))
    expect(normalizeActionInput('mouse.click', { x: 0.1, y: 0.2 })).toEqual({
      x: 0.1,
      y: 0.2,
      button: 'left',
      clicks: 1
    })
    expect(summary('mouse.click', { x: 0.1, y: 0.2 })).toBe('10% across, 20% down')
    expect(summary('mouse.click', { x: 0.1, y: 0.2, button: 'right', clicks: 2 })).toBe(
      'Right button · Double click · 10% across, 20% down'
    )
    expect(summary('mouse.scroll', {})).toBe('Down, 3 notches')
    expect(summary('mouse.scroll', { direction: 'up', notches: 1, x: 0.25 })).toBe('Up, 1 notch · 25% across, 50% down')
    expect(summary('keyboard.press', { keys: 'Alt+F4' })).toBe('Alt+F4')
    expect(summary('keyboard.press', { keys: 'Tab', times: 4 })).toBe('Tab · 4 times')
  })

  it('completes and summarizes the wait for a machine', () => {
    const input = normalizeActionInput('machine.waitForState', { state: 'shut-off' })
    expect(input).toEqual({ state: 'shut-off', timeoutMs: 300_000 })
    expect(summarizeActionInput(englishActionTranslator(), 'machine.waitForState', input)).toBe(
      'Is shut off, up to 300 s'
    )
  })

  it('keeps the argument list of a command, and shows it as one line', () => {
    const input = normalizeActionInput('container.exec', { command: ['sh', '-c', 'ls | wc -l'] })
    expect(input).toEqual({ command: ['sh', '-c', 'ls | wc -l'], timeoutMs: 60_000 })
    expect(normalizeActionInput('container.exec', input)).toEqual(input)
    expect(summarizeActionInput(englishActionTranslator(), 'container.exec', input)).toBe("sh -c 'ls | wc -l'")
  })

  it('completes and summarizes the steps that read text from the screen', () => {
    const input = normalizeActionInput('screen.tapText', { text: 'Next' })
    expect(input).toEqual({ text: 'Next', match: 'contains', timeoutMs: 30_000, intervalMs: 1_000 })
    const t = englishActionTranslator()
    expect(summarizeActionInput(t, 'screen.tapText', input)).toBe('“Next” · up to 30 s')
    expect(summarizeActionInput(t, 'screen.findText', { text: 'Next' })).toBe('“Next”')
    expect(summarizeActionInput(t, 'container.readLogs', {})).toBe('Newest 100 lines')
  })

  it('completes a setting to read with the namespace that its editor shows', () => {
    expect(normalizeActionInput('android.getSetting', { key: 'screen_brightness' })).toEqual({
      namespace: 'system',
      key: 'screen_brightness',
      timeoutMs: 10_000
    })
  })

  it('normalizes imported swipe inputs to backend fields', () => {
    expect(normalizeActionInput('android.swipe', { x1: 'bad', y1: 10 })).toEqual({
      x1: 100,
      y1: 10,
      x2: 100,
      y2: 200,
      durationMs: 300
    })
  })

  it('serializes coordinate actions as absolute backend coordinates', () => {
    expect(normalizeActionInput('android.tap', { x: 540, y: 960 })).toEqual({ x: 540, y: 960 })

    expect(normalizeActionInput('android.swipe', { x1: 540, y1: 1500, x2: 540, y2: 420, durationMs: 300 })).toEqual({
      x1: 540,
      y1: 1500,
      x2: 540,
      y2: 420,
      durationMs: 300
    })
  })
})

describe('automation builder serialization', () => {
  it('round-trips the search region and vision model selection when editing a saved workflow', () => {
    const model = { visionProviderId: 'provider-1', visionModelId: 'model-1' }
    const region = { left: 0.2, top: 0.3, width: 0.4, height: 0.5 }
    const form = definitionToForm({
      apiVersion: 'rebroid.io/automation/v3',
      kind: 'Workflow',
      metadata: { name: 'Locate Żappka' },
      spec: {
        steps: [
          { id: 'observe', uses: 'vision.observe', with: { ...model, maxDetections: 8 } },
          { id: 'locate', uses: 'vision.locate', with: { ...model, region, query: 'Żappka' } }
        ]
      }
    })

    const yaml = buildYaml({ ...form, description: 'Edited description' })
    expect(parse(yaml) as unknown).toMatchObject({
      spec: {
        steps: [{ with: { ...model, maxDetections: 8 } }, { with: { ...model, region, query: 'Żappka' } }]
      }
    })
  })

  it('preserves label matching and the settings of older versions in workflow YAML', () => {
    const textInput = { text: 'Żappka', match: 'contains', timeoutMs: 15000, intervalMs: 500 }
    const steps = [
      { ...defaultStep('android.waitForText'), withJson: JSON.stringify(textInput) },
      { ...defaultStep('android.tapText'), withJson: JSON.stringify(textInput) },
      {
        ...defaultStep('android.launchPackage'),
        withJson: JSON.stringify({ packageName: 'com.example.app', requireSuccess: true })
      }
    ]
    const yaml = buildYaml({ name: 'Device steps', description: '', tags: [], inputs: [], steps })

    expect(yaml.match(/match: contains/g)).toHaveLength(2)
    expect(yaml).toContain('text: Żappka')
    expect(yaml).toContain('requireSuccess: true')
  })

  it('does not persist UI-only step state in YAML', () => {
    const step = {
      ...defaultStep('android.tap'),
      withJson: JSON.stringify({ x: 540, y: 960 }, null, 2),
      uiState: { coordinateMode: 'percent', xPercent: 50, yPercent: 50 }
    }

    const yaml = buildYaml({
      name: 'Coordinate test',
      description: '',
      tags: [],
      inputs: [],
      steps: [step]
    })

    expect(yaml).toContain('x: 540')
    expect(yaml).toContain('y: 960')
    expect(yaml).not.toContain('coordinateMode')
    expect(yaml).not.toContain('xPercent')
  })
})
