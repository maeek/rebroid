import {
  aiCapabilityEffect,
  aiCapabilityEffects,
  isDefaultAiCapability,
  isSelectableAiCapability
} from '@rebroid/core/automation/ai-run'
import { cutText } from '@rebroid/core/text/cut-text'
import type { AutomationActionTranslator } from '../automation-action-definition'
import type { AutomationCommand } from '@/shared/contracts/automation'

const defaultPrompt = 'Inspect the screen and complete the requested task.'
const defaultMaxActions = 20
const defaultTimeoutMs = 120000

export const defaultAiRunInput = () => ({
  prompt: defaultPrompt,
  maxActions: defaultMaxActions,
  timeoutMs: defaultTimeoutMs
})

export const stringValue = (input: Record<string, unknown>, key: string) =>
  typeof input[key] === 'string' ? input[key] : ''

export const numberValue = (input: Record<string, unknown>, key: string, fallback: number) =>
  typeof input[key] === 'number' && Number.isFinite(input[key]) ? input[key] : fallback

export const stringArrayValue = (input: Record<string, unknown>, key: string) =>
  Array.isArray(input[key]) ? input[key].filter((item): item is string => typeof item === 'string') : []

export const summarizeAiRunInput = (input: Record<string, unknown>, t: AutomationActionTranslator) => {
  const prompt = stringValue(input, 'prompt').trim()
  const provider = stringValue(input, 'providerId')
  const model = stringValue(input, 'modelId')
  const visionProvider = stringValue(input, 'visionProviderId')
  const visionModel = stringValue(input, 'visionModelId')
  const maxActions = numberValue(input, 'maxActions', defaultMaxActions)
  const timeoutSeconds = Math.round(numberValue(input, 'timeoutMs', defaultTimeoutMs) / 1000)
  const preview = prompt.length > 72 ? `${cutText(prompt, 72)}...` : prompt || t('aiRun.noPrompt')
  const fallback = t('aiRun.default')
  const vision =
    visionProvider || visionModel
      ? t('aiRun.summaryVision', { model: `${visionProvider || fallback}${visionModel ? `/${visionModel}` : ''}` })
      : ''
  return t('aiRun.summary', {
    prompt: preview,
    model: `${provider || fallback}${model ? `/${model}` : ''}`,
    vision,
    seconds: timeoutSeconds,
    actions: maxActions
  })
}

/** The tools the agent may be given, from those that only look to those that change the network. */
export const selectableAiRunCommands = (commands: AutomationCommand[]) =>
  commands
    .filter(command => isSelectableAiCapability(command.uses))
    .sort((left, right) => effectOrder(left) - effectOrder(right) || left.uses.localeCompare(right.uses))

const effectOrder = ({ uses }: AutomationCommand) => {
  const effect = aiCapabilityEffect(uses)
  return effect ? aiCapabilityEffects.indexOf(effect) : aiCapabilityEffects.length
}

export const defaultAiRunCapabilities = (commands: AutomationCommand[]) =>
  commands.filter(command => isDefaultAiCapability(command.uses)).map(command => command.uses)
