import { stepUsesAi } from '@rebroid/core/automation/definition'

/**
 * What an administrator can keep from every AI assistant, in the groups of the page. What is not here, such as looking,
 * clicking, typing and waiting, belongs to using a machine at all. Shell commands have rules of their own.
 */
export const assistantActionGroups = [
  { id: 'machines', actions: ['startMachines', 'stopMachines', 'takeSnapshots', 'restoreSnapshots'] },
  { id: 'android', actions: ['changeApps', 'useFiles', 'changeNetwork'] },
  { id: 'automation', actions: ['runWorkflows', 'saveWorkflows', 'useAiProviders'] }
] as const

export type AssistantAction = (typeof assistantActionGroups)[number]['actions'][number]

export const assistantActions: readonly AssistantAction[] = assistantActionGroups.flatMap(({ actions }) => actions)

/** The steps of each action. The last three are not steps alone: whoever starts, saves or asks a model checks them. */
const stepsOfAction: Readonly<Partial<Record<AssistantAction, readonly string[]>>> = {
  startMachines: ['machine.start', 'machine.resume'],
  stopMachines: ['machine.shutdown', 'machine.forceOff', 'machine.restart', 'machine.reset', 'machine.pause'],
  takeSnapshots: ['machine.createSnapshot'],
  restoreSnapshots: ['machine.revertSnapshot', 'machine.deleteSnapshot'],
  changeApps: ['android.installApk', 'android.uninstallPackage', 'android.clearPackageData'],
  useFiles: [
    'android.pushFile',
    'android.pullFile',
    'android.deleteFile',
    'android.listFiles',
    'android.fileExists',
    'assert.fileExists'
  ],
  changeNetwork: [
    'android.network.allowCidr',
    'android.network.removeAllowedCidr',
    'android.network.clearAllowedCidrs',
    'android.network.setRestrictions',
    'android.network.resetPolicy',
    'android.network.setEgressGateway'
  ],
  useAiProviders: ['ai.run', 'vision.observe', 'vision.locate']
}

/** The actions that a step needs. One that looks for something with an AI model needs that as well. */
export const actionsOfStep = (step: { uses: string; with: Record<string, unknown> }) =>
  assistantActions.filter(
    action =>
      stepsOfAction[action]?.includes(step.uses) || (action === 'useAiProviders' && stepUsesAi({ id: '', ...step }))
  )
