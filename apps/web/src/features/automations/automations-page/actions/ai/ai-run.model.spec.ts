import { renderHook } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { defaultAiRunCapabilities, selectableAiRunCommands, summarizeAiRunInput } from './ai-run.model'
import type { AutomationCommand } from '@/shared/contracts/automation'

const command = (uses: string): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: ['android'],
  inputSchema: {},
  outputs: [],
  editor: {
    inputDefaults: {},
    inputFieldOrder: [],
    yamlSnippetFields: []
  }
})

describe('ai run action model', () => {
  it('summarizes planner, vision, timeout, and action limits', () => {
    expect(
      summarizeAiRunInput(
        {
          prompt: 'Inspect the current display',
          providerId: 'planner-provider',
          modelId: 'planner-model',
          visionProviderId: 'vision-provider',
          visionModelId: 'vision-model',
          maxActions: 7,
          timeoutMs: 45000
        },
        renderHook(() => useTranslations('automationActions')).result.current
      )
    ).toBe(
      'Inspect the current display · device control planner-provider/planner-model · vision vision-provider/vision-model · 45s · 7 actions'
    )
  })

  it('lists tools by effect, names the defaults and excludes unsupported commands', () => {
    const commands = selectableAiRunCommands([
      command('ai.run'),
      command('android.adbShell'),
      command('android.tap'),
      command('android.tapText'),
      command('flow.wait'),
      command('android.network.resetPolicy'),
      command('android.deleteFile'),
      command('clipboard.read'),
      command('android.waitForText'),
      command('flow.stop'),
      command('vision.locate')
    ])

    expect(commands.map(item => item.uses)).toEqual([
      'clipboard.read',
      'vision.locate',
      'flow.wait',
      'android.deleteFile',
      'android.network.resetPolicy'
    ])
    expect(defaultAiRunCapabilities(commands)).toEqual(['vision.locate', 'flow.wait'])
  })
})
