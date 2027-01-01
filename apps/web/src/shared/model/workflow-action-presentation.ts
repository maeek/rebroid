import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'

export const automationActionGroups = [
  'Flow control',
  'Device & apps',
  'Power',
  'Snapshots',
  'Container',
  'Touch & gestures',
  'Mouse & keyboard',
  'Text & clipboard',
  'Timing',
  'Checks',
  'Screen & vision',
  'Files',
  'Network',
  'AI',
  'Debugging'
] as const

export type AutomationActionGroup = (typeof automationActionGroups)[number]

/** Message ids for the groups, looked up as `catalog.actionGroup.<id>`. */
export const automationActionGroupKeys: Readonly<Record<AutomationActionGroup, string>> = {
  'Flow control': 'flowControl',
  'Device & apps': 'deviceApps',
  Power: 'power',
  Snapshots: 'snapshots',
  Container: 'container',
  'Touch & gestures': 'touchGestures',
  'Mouse & keyboard': 'mouseKeyboard',
  'Text & clipboard': 'textClipboard',
  Timing: 'timing',
  Checks: 'checks',
  'Screen & vision': 'screenVision',
  Files: 'files',
  Network: 'network',
  AI: 'ai',
  Debugging: 'debugging'
}
type Presentation = readonly [group: AutomationActionGroup, label: string, keywords?: string]

export const automationActionPresentation: Readonly<Partial<Record<string, Presentation>>> = {
  'android.launchPackage': ['Device & apps', 'Launch app', 'open application package'],
  'android.launchActivity': ['Device & apps', 'Launch activity', 'open start screen class component extras'],
  'android.openLink': ['Device & apps', 'Open link', 'URL deep link browser web address'],
  'android.installApk': ['Device & apps', 'Install APK', 'application package update library'],
  'android.stopPackage': ['Device & apps', 'Stop app', 'force stop close kill application package'],
  'android.clearPackageData': ['Device & apps', 'Clear app data', 'reset sign out storage cache application package'],
  'android.uninstallPackage': ['Device & apps', 'Uninstall app', 'remove delete application package'],
  'android.viewerCommand': ['Device & apps', 'Device control', 'viewer command go home back wake recents volume'],
  'android.key': ['Device & apps', 'Press Android key', 'keycode keyboard enter'],
  'android.openSystemSettings': ['Device & apps', 'Open Android Settings'],
  'android.expandQuickSettings': ['Device & apps', 'Show quick settings', 'panel tiles pull down settings'],
  'android.collapsePanels': ['Device & apps', 'Close Android panels', 'quick settings'],
  'android.rotateDisplay': ['Device & apps', 'Set screen orientation', 'rotation portrait landscape'],
  'android.listPackages': ['Device & apps', 'List installed apps', 'package IDs'],
  'android.readLog': ['Device & apps', 'Read Android log', 'logcat logs crash error output'],
  'android.getSetting': ['Device & apps', 'Read Android setting', 'namespace'],
  'android.adbShell': ['Device & apps', 'Run ADB shell command', 'terminal'],
  'machine.start': ['Power', 'Start machine', 'power on boot turn on virtual machine VM container Docker'],
  'machine.waitForState': [
    'Power',
    'Wait for machine state',
    'running shut off guest agent healthy health check virtual machine VM container Docker'
  ],
  'machine.shutdown': ['Power', 'Shut down machine', 'power off stop turn off virtual machine VM container Docker'],
  'machine.restart': ['Power', 'Restart machine', 'reboot virtual machine VM container Docker'],
  'machine.forceOff': ['Power', 'Force off machine', 'power off stop kill virtual machine VM container Docker'],
  'machine.pause': ['Power', 'Pause machine', 'suspend freeze virtual machine VM container Docker'],
  'machine.resume': ['Power', 'Resume machine', 'unpause continue virtual machine VM container Docker'],
  'machine.reset': ['Power', 'Reset machine', 'hard reset reboot button virtual machine VM'],
  'machine.readState': [
    'Power',
    'Read machine state',
    'status running paused off health virtual machine VM container Docker'
  ],
  'machine.createSnapshot': ['Snapshots', 'Take snapshot', 'create save backup restore point virtual machine VM'],
  'machine.revertSnapshot': ['Snapshots', 'Revert to snapshot', 'restore roll back undo reset virtual machine VM'],
  'machine.deleteSnapshot': ['Snapshots', 'Delete snapshot', 'remove virtual machine VM'],
  'container.readLogs': ['Container', 'Read container log', 'logs output lines Docker'],
  'container.exec': ['Container', 'Run command in container', 'exec terminal shell program script Docker'],
  'android.tapText': ['Touch & gestures', 'Tap text', 'click label accessibility'],
  'screen.tap': ['Touch & gestures', 'Tap relative position', 'percent screen coordinates'],
  'screen.swipe': ['Touch & gestures', 'Swipe', 'direction relative position drag scroll up down left right'],
  'android.tap': ['Touch & gestures', 'Tap by pixels', 'absolute coordinates'],
  'android.swipe': ['Touch & gestures', 'Swipe by pixels', 'drag absolute coordinates'],
  'mouse.click': [
    'Mouse & keyboard',
    'Click',
    'mouse left right middle button double click context menu pointer press'
  ],
  'mouse.scroll': ['Mouse & keyboard', 'Scroll', 'mouse wheel up down page'],
  'keyboard.press': [
    'Mouse & keyboard',
    'Press keys',
    'keyboard key combination shortcut hotkey Enter Escape Tab Win Ctrl Alt Shift Delete F5'
  ],
  'screen.typeText': ['Text & clipboard', 'Type text', 'input keyboard'],
  'clipboard.write': ['Text & clipboard', 'Set clipboard', 'copy'],
  'clipboard.read': ['Text & clipboard', 'Read clipboard', 'paste'],
  'flow.wait': ['Timing', 'Wait for a duration', 'delay pause sleep'],
  'android.waitForText': ['Timing', 'Wait for text', 'label ready visible'],
  'flow.stop': ['Flow control', 'End workflow successfully', 'stop return'],
  'flow.fail': ['Flow control', 'Fail workflow', 'error terminate'],
  'android.assertTextExists': ['Checks', 'Require text on screen', 'assert text exists visible'],
  'android.assertTextMissing': ['Checks', 'Require text off screen', 'assert text missing absent'],
  'assert.fileExists': ['Checks', 'Require Android file', 'assert file exists'],
  'android.pushFile': ['Files', 'Write file to Android', 'push upload'],
  'android.pullFile': ['Files', 'Read file from Android', 'pull download'],
  'android.deleteFile': ['Files', 'Delete Android file', 'remove'],
  'android.fileExists': ['Files', 'Check whether file exists', 'check path'],
  'android.listFiles': ['Files', 'List Android files', 'directory contents'],
  'screen.capture': ['Screen & vision', 'Capture screenshot', 'save artifact screen image'],
  'vision.observe': ['Screen & vision', 'Observe screen', 'OCR detections'],
  'vision.locate': ['Screen & vision', 'Find on screen', 'locate OCR element text'],
  'screen.findText': ['Screen & vision', 'Find text in picture', 'OCR read recognize'],
  'screen.readText': ['Screen & vision', 'Read all text in picture', 'OCR recognize lines'],
  'screen.readUi': ['Screen & vision', 'Read screen elements', 'UI hierarchy accessibility buttons labels dump tree'],
  'screen.waitForText': ['Screen & vision', 'Wait for text in picture', 'OCR read recognize visible'],
  'screen.tapText': ['Screen & vision', 'Click text in picture', 'OCR read recognize tap button label'],
  'android.network.allowCidr': ['Network', 'Allow IPv4 address or range', 'CIDR allowlist'],
  'android.network.removeAllowedCidr': ['Network', 'Remove allowed IPv4 address or range', 'CIDR allowlist'],
  'android.network.clearAllowedCidrs': ['Network', 'Clear custom allowlist', 'CIDR'],
  'android.network.setRestrictions': ['Network', 'Set network restrictions', 'firewall internet'],
  'android.network.resetPolicy': ['Network', 'Reset network policy', 'firewall CIDR'],
  'android.network.setEgressGateway': ['Network', 'Set egress gateway', 'VPN exit country IP route direct'],
  'debug.log': ['Debugging', 'Write to run log', 'message trace'],
  'ai.run': ['AI', 'Run a device agent task', 'AI prompt model']
}

const managementPrefix = 'rebroid.'
const namedElsewhere: Readonly<Partial<Record<string, string>>> = {
  'flow.forEach': 'blocks.forEach',
  'flow.machines': 'blocks.machines',
  'flow.always': 'blocks.always',
  [workflowRunUses]: 'action.workflow.run.name'
}

/** The message that names a step. A step of an unknown release has none. */
export const workflowStepMessageKey = (uses: string) => {
  if (uses.startsWith(managementPrefix)) return `managementSteps.action.${uses.slice(managementPrefix.length)}.name`
  const key = namedElsewhere[uses]
  return key ? `managementSteps.${key}` : `catalog.action.${currentStepName(uses)}`
}

/** Also names steps of finished runs, which keep the names of the format they ran in. */
export const workflowRunStepLabel = (uses: string) => {
  if (uses === 'flow.condition') return 'Condition'
  if (uses === 'flow.switch') return 'Switch'
  if (uses === 'flow.repeat') return 'Repeat'
  if (uses === 'flow.ref') return 'Go back'
  return automationActionPresentation[currentStepName(uses)]?.[1] ?? 'Workflow step'
}
