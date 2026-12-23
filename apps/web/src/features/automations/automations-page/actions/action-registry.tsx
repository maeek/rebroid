import { hasActionInputBinding } from '@rebroid/core/automation/command-registry'
import { aiRunAction } from './ai/ai-run.action'
import { adbShellAction } from './android/adb-shell.action'
import {
  collapsePanelsAction,
  expandQuickSettingsAction,
  getSettingAction,
  openSystemSettingsAction
} from './android/android-system.action'
import { getClipboardAction } from './android/get-clipboard.action'
import { inputTextAction } from './android/input-text.action'
import { keyAction } from './android/key.action'
import { launchPackageAction } from './android/launch-package.action'
import { listPackagesAction } from './android/list-packages.action'
import { rotateDisplayAction } from './android/rotate-display.action'
import { screenshotAction } from './android/screenshot.action'
import { setClipboardAction } from './android/set-clipboard.action'
import { swipeNormalizedAction } from './android/swipe-normalized.action'
import { swipeAction } from './android/swipe.action'
import { tapNormalizedAction } from './android/tap-normalized.action'
import { tapTextAction } from './android/tap-text.action'
import { tapAction } from './android/tap.action'
import { viewerCommandAction } from './android/viewer-command.action'
import { waitForTextAction } from './android/wait-for-text.action'
import { waitAction } from './android/wait.action'
import { assertFileExistsAction } from './assertions/file-exists.action'
import { textExistsAction, textMissingAction } from './assertions/text-assertions.action'
import { runContainerCommandAction } from './container/run-command.action'
import { logAction } from './debug/log.action'
import { mouseClickAction } from './desktop/mouse-click.action'
import { mouseScrollAction } from './desktop/mouse-scroll.action'
import { pressKeysAction } from './desktop/press-keys.action'
import { deleteFileAction } from './files/delete-file.action'
import { fileExistsAction } from './files/file-exists.action'
import { listFilesAction } from './files/list-files.action'
import { pullFileAction } from './files/pull-file.action'
import { pushFileAction } from './files/push-file.action'
import { failAction } from './flow/fail.action'
import { stopAction } from './flow/stop.action'
import {
  forceOffMachineAction,
  restartMachineAction,
  shutdownMachineAction,
  startMachineAction
} from './machine/power.action'
import { createSnapshotAction, revertSnapshotAction } from './machine/snapshot.action'
import { waitForMachineStateAction } from './machine/wait-for-state.action'
import { allowCidrAction } from './network/allow-cidr.action'
import { clearAllowedCidrsAction } from './network/clear-allowed-cidrs.action'
import { removeAllowedCidrAction } from './network/remove-allowed-cidr.action'
import { resetPolicyAction } from './network/reset-policy.action'
import { setEgressGatewayAction } from './network/set-egress-gateway.action'
import { setRestrictionsAction } from './network/set-restrictions.action'
import { SchemaActionFields } from './shared/schema-action-fields'
import { visionLocateAction } from './vision/locate.action'
import { visionObserveAction } from './vision/observe.action'
import type { AutomationActionDefinition, AutomationActionTranslator } from './automation-action-definition'
import type { AutomationCommand } from '@/shared/contracts/automation'

const actionDefinitions = [
  waitAction,
  viewerCommandAction,
  expandQuickSettingsAction,
  collapsePanelsAction,
  rotateDisplayAction,
  keyAction,
  listPackagesAction,
  launchPackageAction,
  openSystemSettingsAction,
  getSettingAction,
  adbShellAction,
  tapAction,
  tapNormalizedAction,
  swipeAction,
  swipeNormalizedAction,
  mouseClickAction,
  mouseScrollAction,
  pressKeysAction,
  inputTextAction,
  setClipboardAction,
  getClipboardAction,
  waitForTextAction,
  tapTextAction,
  pushFileAction,
  pullFileAction,
  deleteFileAction,
  fileExistsAction,
  listFilesAction,
  screenshotAction,
  allowCidrAction,
  removeAllowedCidrAction,
  clearAllowedCidrsAction,
  setRestrictionsAction,
  resetPolicyAction,
  setEgressGatewayAction,
  textExistsAction,
  textMissingAction,
  assertFileExistsAction,
  stopAction,
  failAction,
  logAction,
  visionObserveAction,
  visionLocateAction,
  startMachineAction,
  waitForMachineStateAction,
  shutdownMachineAction,
  restartMachineAction,
  forceOffMachineAction,
  createSnapshotAction,
  revertSnapshotAction,
  runContainerCommandAction,
  aiRunAction
] satisfies AutomationActionDefinition[]

const actionDefinitionByUses = new Map(actionDefinitions.map(definition => [definition.uses, definition]))

const fallbackAppearance = (uses: string): Pick<AutomationActionDefinition, 'category' | 'iconKey'> => {
  if (uses.startsWith('ai.')) return { category: 'AI', iconKey: 'sparkles' }
  if (uses.startsWith('vision.')) return { category: 'Vision', iconKey: 'search' }
  if (uses.startsWith('android.network.')) return { category: 'Network', iconKey: 'network' }
  if (uses.startsWith('screen.')) return { category: 'Touch', iconKey: 'click' }
  if (uses.startsWith('mouse.')) return { category: 'Desktop', iconKey: 'mouse' }
  if (uses.startsWith('keyboard.')) return { category: 'Desktop', iconKey: 'keyboard' }
  if (uses.startsWith('clipboard.')) return { category: 'Text', iconKey: 'message' }
  if (uses.startsWith('assert.')) return { category: 'Assertions', iconKey: 'check' }
  if (uses.startsWith('flow.')) return { category: 'Flow', iconKey: 'route' }
  if (uses.startsWith('debug.')) return { category: 'Debug', iconKey: 'debug' }
  if (uses.includes('File')) return { category: 'Files', iconKey: 'file' }
  return { category: 'Device', iconKey: 'device' }
}

const createFallbackDefinition = (uses: string, command?: AutomationCommand): AutomationActionDefinition => {
  return {
    uses,
    ...fallbackAppearance(uses),
    label: command?.label ?? uses,
    description: command?.description,
    defaultInput: () => ({ ...command?.editor.inputDefaults }),
    summary: input => {
      const entries = Object.entries(input)
      if (entries.length === 0) return command?.description ?? ''

      return entries
        .slice(0, 3)
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join(', ')
    },
    renderEditor: props => <SchemaActionFields {...props} />
  }
}

export const getAutomationActionDefinitions = () => actionDefinitions

export const getAutomationActionDefinition = (uses: string, command?: AutomationCommand): AutomationActionDefinition =>
  actionDefinitionByUses.get(uses) ?? createFallbackDefinition(uses, command)

export const getDefaultActionInput = (uses: string, command?: AutomationCommand) =>
  getAutomationActionDefinition(uses, command).defaultInput()

const hasRuntimeBinding = (value: unknown) =>
  hasActionInputBinding(value) || (typeof value === 'object' && value !== null && '$input' in value)
export const normalizeActionInput = (uses: string, input: Record<string, unknown>) => {
  if (Object.values(input).some(hasRuntimeBinding)) return input
  const definition = getAutomationActionDefinition(uses)
  return definition.normalizeInput ? { ...input, ...definition.normalizeInput(input) } : input
}

export const getActionUiStateFromInput = (uses: string, input: Record<string, unknown>) => {
  const definition = getAutomationActionDefinition(uses)
  return definition.fromBackendInput ? definition.fromBackendInput(input) : {}
}

export const getBackendActionInput = (
  uses: string,
  input: Record<string, unknown>,
  uiState: Record<string, unknown> = {}
) => {
  if (Object.values(input).some(hasRuntimeBinding)) return input
  const definition = getAutomationActionDefinition(uses)
  const normalizedInput = normalizeActionInput(uses, input)
  return definition.toBackendInput
    ? { ...normalizedInput, ...definition.toBackendInput(normalizedInput, uiState) }
    : normalizedInput
}

export const summarizeActionInput = (
  t: AutomationActionTranslator,
  uses: string,
  input: Record<string, unknown>,
  command?: AutomationCommand
) => getAutomationActionDefinition(uses, command).summary(input, t)
