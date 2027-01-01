import { renderHook } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import {
  getAutomationActionDefinition,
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
  'android.launchActivity',
  'android.openLink',
  'android.readLog',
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
  'screen.readUi',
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
})
