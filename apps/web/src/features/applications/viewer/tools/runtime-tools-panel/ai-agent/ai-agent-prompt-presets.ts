import type { AiAgentTarget } from './ai-agent-target'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'

type AiAgentPromptPreset = {
  id: string
  label: string
  prompt: string
}

const appLabel = (app: AiAgentTarget) => `${app.name} (${app.id})`

export const aiAgentPromptPresets = (
  app: AiAgentTarget,
  t: ViewerTranslator<'viewer.ai.presets'>
): AiAgentPromptPreset[] =>
  [
    {
      id: 'inspect-screen',
      label: t('inspectScreen'),
      prompt: [
        `Inspect the current screen in ${appLabel(app)}.`,
        'Report the visible app/screen, available controls, and the safest confirmed next action without guessing unlabeled icons.'
      ].join(' ')
    },
    {
      id: 'open-settings',
      label: t('openSettings'),
      prompt: [
        'Open Android system Settings using confirmed package or Settings intent routes.',
        'Observe the result and report the visible settings screen.'
      ].join(' ')
    },
    {
      id: 'find-package',
      label: t('findPackage'),
      prompt: [
        'List installed Android packages with a narrow query related to the task.',
        'Explain which package or route is confirmed before launching anything.'
      ].join(' ')
    },
    {
      id: 'read-screen-text',
      label: t('readScreenText'),
      prompt: [
        `Extract the important visible text from ${appLabel(app)}.`,
        'Group labels, values, alerts, and navigation items so the result is easy to scan.'
      ].join(' ')
    },
    {
      id: 'navigate-safely',
      label: t('navigateSafely'),
      prompt: [
        `Use the latest observation in ${appLabel(app)} to choose one confirmed navigation action.`,
        'Execute it, observe again, and stop if the expected screen is not reached.'
      ].join(' ')
    }
  ].filter(preset => !app.attachmentId || !['open-settings', 'find-package'].includes(preset.id))
