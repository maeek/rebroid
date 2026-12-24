import { renderHook } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { buildYaml, definitionToForm } from '../../editor/builder-utils'
import { parseStepInput } from '../../steps/shared/automation-step-utils'
import { defaultAiRunCapabilities, selectableAiRunCommands, summarizeAiRunInput } from './ai-run.model'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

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
  it('preserves the complete AI input through a visual prompt edit and YAML serialization', () => {
    const definition = parse(`
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Open Żappka
spec:
  steps:
    - id: open
      uses: ai.run
      with:
        prompt: Open Żappka
        conversation:
          - role: user
            content: Use the launcher
        clientMessageId: message-1
        providerId: local
        modelId: controller-model
        visionProviderId: separate
        visionModelId: vision-model
        maxActions: 7
        timeoutMs: 45000
        capabilities: []
        agentMode: planned
        rawShellPolicy: allowlisted
`) as AutomationDefinition
    const form = definitionToForm(definition)
    const step = form.steps[0]
    const original = definition.spec.steps[0]
    if (step?.kind !== 'action' || !original || !('with' in original)) throw new Error('Expected an action')
    const prompt = 'Open Żappka and verify the app is visible'
    step.withJson = JSON.stringify({ ...parseStepInput(step), prompt })

    expect(parse(buildYaml(form)) as unknown).toMatchObject({
      spec: { steps: [{ with: { ...original.with, prompt } }] }
    })
  })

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
