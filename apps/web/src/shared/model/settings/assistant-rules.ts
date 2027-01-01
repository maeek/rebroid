import { stepUsesAi } from '@rebroid/core/automation/definition'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionId } from '@/shared/permissions/permissions'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

/** How much of an area is allowed. A level holds the rules of those before it. */
export const assistantLevels = ['off', 'view', 'standard', 'full'] as const
export type AssistantLevel = (typeof assistantLevels)[number]

type RuleDefinition = {
  id: string
  /** The lowest level that holds the rule. */
  level: Exclude<AssistantLevel, 'off'>
  /** What it changes can be gone for good. */
  losesData?: true
  /** The scope that a token needs besides `machines:control`. */
  scope?: ApiTokenScope
  /** The permissions that the owner of the token needs, each of them. */
  permissions?: readonly PermissionId[]
  /** Permissions for parts of the rule, of which the owner needs one. Each action asks for its own. */
  anyPermission?: readonly PermissionId[]
  /** Only an administrator can do this, whatever the permissions. */
  administrator?: true
}

type AreaDefinition = {
  id: string
  /** Nothing of the area works while it is off. */
  feature?: FeatureFlagKey
  /** The first rule is to see what the area has. Without it the others have no effect. */
  rules: readonly [RuleDefinition, ...RuleDefinition[]]
}

/**
 * What an administrator allows AI assistants, in the order of the page. Everything an assistant can do has a rule here:
 * the steps of workflows through `rulesOfStep`, and the operations of the public API through their own `rule`.
 */
const areas = [
  {
    id: 'screen',
    rules: [
      {
        id: 'screen.see',
        level: 'view',
        permissions: ['automations:run'],
        anyPermission: ['applications:capture-screenshot', 'virtual-machines:open-console', 'container-workspaces:open']
      },
      {
        id: 'screen.input',
        level: 'standard',
        permissions: ['automations:run'],
        anyPermission: [
          'applications:control-viewer',
          'virtual-machines:control-console',
          'container-workspaces:control'
        ]
      },
      {
        id: 'screen.clipboard',
        level: 'standard',
        permissions: ['automations:run'],
        anyPermission: ['applications:sync-clipboard', 'virtual-machines:sync-console-clipboard']
      }
    ]
  },
  {
    id: 'android',
    feature: 'feature.android',
    rules: [
      { id: 'android.read', level: 'view' },
      { id: 'android.readLog', level: 'view', permissions: ['applications:view-logs'] },
      {
        id: 'android.power',
        level: 'standard',
        scope: 'apps:write',
        anyPermission: ['applications:start', 'applications:stop']
      },
      { id: 'android.apps', level: 'standard', permissions: ['applications:control-viewer'] },
      {
        id: 'android.files',
        level: 'standard',
        anyPermission: ['applications:transfer-files', 'applications:manage-files']
      },
      { id: 'android.create', level: 'full', scope: 'apps:write', permissions: ['applications:create'] },
      { id: 'android.update', level: 'full', scope: 'apps:write' },
      { id: 'android.network', level: 'full', permissions: ['applications:configure-egress'] },
      {
        id: 'android.removeApps',
        level: 'full',
        losesData: true,
        permissions: ['automations:run', 'applications:control-viewer']
      },
      { id: 'android.deleteFiles', level: 'full', losesData: true, permissions: ['applications:manage-files'] },
      {
        id: 'android.delete',
        level: 'full',
        losesData: true,
        scope: 'apps:write',
        permissions: ['applications:delete']
      }
    ]
  },
  {
    id: 'phones',
    feature: 'feature.external-devices',
    // All but adding and connecting a phone is a step, and steps are runs.
    rules: [
      { id: 'phones.read', level: 'view', permissions: ['devices:use-external'] },
      {
        id: 'phones.readLog',
        level: 'view',
        permissions: ['automations:run', 'devices:use-external', 'applications:view-logs']
      },
      { id: 'phones.connect', level: 'standard', scope: 'devices:write', permissions: ['devices:use-external'] },
      {
        id: 'phones.apps',
        level: 'standard',
        permissions: ['automations:run', 'devices:use-external', 'applications:control-viewer']
      },
      {
        id: 'phones.files',
        level: 'standard',
        permissions: ['automations:run', 'devices:use-external', 'applications:transfer-files']
      },
      { id: 'phones.enroll', level: 'full', scope: 'devices:write', permissions: ['devices:enroll-external'] },
      {
        id: 'phones.removeApps',
        level: 'full',
        losesData: true,
        permissions: ['automations:run', 'devices:use-external', 'applications:control-viewer']
      },
      {
        id: 'phones.deleteFiles',
        level: 'full',
        losesData: true,
        permissions: ['automations:run', 'devices:use-external', 'applications:manage-files']
      }
    ]
  },
  {
    id: 'vm',
    feature: 'feature.virtual-machines',
    rules: [
      { id: 'vm.read', level: 'view', scope: 'virtual-machines:read', permissions: ['virtual-machines:view'] },
      { id: 'vm.start', level: 'standard', scope: 'virtual-machines:use', permissions: ['virtual-machines:start'] },
      {
        id: 'vm.stop',
        level: 'standard',
        scope: 'virtual-machines:use',
        anyPermission: ['virtual-machines:stop', 'virtual-machines:restart']
      },
      {
        id: 'vm.snapshot',
        level: 'standard',
        scope: 'virtual-machines:use',
        permissions: ['virtual-machines:manage-snapshots']
      },
      { id: 'vm.create', level: 'full', scope: 'virtual-machines:write', permissions: ['virtual-machines:create'] },
      {
        id: 'vm.setUp',
        level: 'full',
        scope: 'virtual-machines:write',
        anyPermission: [
          'virtual-machines:edit-details',
          'virtual-machines:change-autostart',
          'virtual-machines:configure-console'
        ]
      },
      {
        id: 'vm.update',
        level: 'full',
        losesData: true,
        scope: 'virtual-machines:write',
        permissions: ['virtual-machines:edit-details']
      },
      {
        id: 'vm.forceOff',
        level: 'full',
        losesData: true,
        scope: 'virtual-machines:use',
        anyPermission: ['virtual-machines:stop', 'virtual-machines:restart']
      },
      {
        id: 'vm.revert',
        level: 'full',
        losesData: true,
        scope: 'virtual-machines:use',
        permissions: ['virtual-machines:manage-snapshots']
      },
      {
        id: 'vm.delete',
        level: 'full',
        losesData: true,
        scope: 'virtual-machines:write',
        permissions: ['virtual-machines:delete']
      },
      { id: 'vm.templates', level: 'full', losesData: true, scope: 'virtual-machines:write', administrator: true }
    ]
  },
  {
    id: 'workspace',
    feature: 'feature.container-workspaces',
    rules: [
      {
        id: 'workspace.read',
        level: 'view',
        scope: 'container-workspaces:read',
        permissions: ['container-workspaces:view']
      },
      {
        id: 'workspace.create',
        level: 'standard',
        scope: 'container-workspaces:write',
        permissions: ['container-workspaces:create']
      },
      {
        id: 'workspace.start',
        level: 'standard',
        scope: 'container-workspaces:use',
        permissions: ['container-workspaces:operate']
      },
      {
        id: 'workspace.stop',
        level: 'standard',
        losesData: true,
        scope: 'container-workspaces:use',
        permissions: ['container-workspaces:operate']
      },
      {
        id: 'workspace.update',
        level: 'full',
        scope: 'container-workspaces:write',
        anyPermission: ['container-workspaces:change-idle-limit', 'container-workspaces:operate']
      },
      {
        id: 'workspace.delete',
        level: 'full',
        losesData: true,
        scope: 'container-workspaces:write',
        permissions: ['container-workspaces:operate']
      },
      {
        id: 'workspace.templates',
        level: 'full',
        losesData: true,
        scope: 'container-workspaces:write',
        administrator: true
      }
    ]
  },
  {
    id: 'remote',
    feature: 'feature.remote-desktops',
    rules: [
      { id: 'remote.read', level: 'view', scope: 'remote-desktops:read', permissions: ['remote-desktops:view'] },
      {
        id: 'remote.write',
        level: 'standard',
        scope: 'remote-desktops:write',
        permissions: ['remote-desktops:create']
      },
      {
        id: 'remote.delete',
        level: 'full',
        losesData: true,
        scope: 'remote-desktops:write',
        permissions: ['remote-desktops:create']
      }
    ]
  },
  {
    id: 'apk',
    feature: 'feature.android',
    rules: [
      { id: 'apk.read', level: 'view', scope: 'apks:read' },
      { id: 'apk.upload', level: 'standard', scope: 'apks:write', permissions: ['applications:upload-apk'] },
      {
        id: 'apk.review',
        level: 'full',
        scope: 'apks:write',
        permissions: ['apks:review'],
        anyPermission: ['apks:block']
      },
      { id: 'apk.delete', level: 'full', losesData: true, scope: 'apks:write', permissions: ['apks:delete'] }
    ]
  },
  {
    id: 'workflow',
    feature: 'feature.workflows',
    rules: [
      { id: 'workflow.read', level: 'view', scope: 'workflows:read', permissions: ['automations:run'] },
      { id: 'workflow.run', level: 'standard', scope: 'runs:start', permissions: ['automations:run'] },
      { id: 'workflow.write', level: 'standard', scope: 'workflows:write', permissions: ['automations:manage'] },
      { id: 'workflow.triggers', level: 'standard', scope: 'workflows:write', permissions: ['automations:manage'] },
      {
        id: 'workflow.delete',
        level: 'full',
        losesData: true,
        scope: 'workflows:write',
        permissions: ['automations:manage']
      }
    ]
  },
  {
    id: 'notification',
    // Which destinations take messages is decided at each of them.
    rules: [
      {
        id: 'notification.send',
        level: 'standard',
        scope: 'notifications:send',
        permissions: ['automations:run']
      }
    ]
  },
  {
    id: 'ai',
    feature: 'feature.ai',
    rules: [{ id: 'ai.use', level: 'full', permissions: ['automations:run-ai'] }]
  },
  {
    id: 'docker',
    feature: 'feature.docker',
    rules: [
      { id: 'docker.read', level: 'view', scope: 'docker:read', administrator: true },
      { id: 'docker.power', level: 'standard', losesData: true, scope: 'containers:use', administrator: true },
      { id: 'docker.update', level: 'standard', losesData: true, scope: 'docker:write', administrator: true },
      { id: 'docker.write', level: 'full', losesData: true, scope: 'docker:write', administrator: true },
      { id: 'docker.remove', level: 'full', losesData: true, scope: 'docker:write', administrator: true },
      { id: 'docker.removeData', level: 'full', losesData: true, scope: 'docker:write', administrator: true }
    ]
  },
  {
    id: 'host',
    rules: [
      { id: 'host.read', level: 'view', scope: 'hosts:read', administrator: true },
      { id: 'host.reconnect', level: 'standard', scope: 'hosts:write', administrator: true },
      { id: 'host.write', level: 'full', scope: 'hosts:write', administrator: true },
      { id: 'host.remove', level: 'full', losesData: true, scope: 'hosts:write', administrator: true }
    ]
  },
  {
    id: 'admin',
    rules: [
      { id: 'admin.read', level: 'view', scope: 'platform:read', administrator: true },
      { id: 'admin.backup', level: 'standard', scope: 'platform:write', administrator: true },
      { id: 'admin.maintenance', level: 'standard', losesData: true, scope: 'platform:write', administrator: true },
      { id: 'admin.users', level: 'full', scope: 'users:write', administrator: true },
      { id: 'admin.settings', level: 'full', losesData: true, scope: 'platform:write', administrator: true },
      { id: 'admin.features', level: 'full', scope: 'platform:write', administrator: true },
      // Apart from the others, so that a schedule can remove old backups without more rights than that.
      { id: 'admin.deleteBackup', level: 'full', losesData: true, scope: 'platform:write', administrator: true },
      { id: 'admin.delete', level: 'full', losesData: true, scope: 'platform:write', administrator: true }
    ]
  }
] as const satisfies readonly AreaDefinition[]

export type AssistantAreaId = (typeof areas)[number]['id']
export type AssistantRuleId = (typeof areas)[number]['rules'][number]['id']
export type AssistantRule = RuleDefinition & { id: AssistantRuleId }
export type AssistantArea = {
  id: AssistantAreaId
  feature?: FeatureFlagKey
  rules: readonly [AssistantRule, ...AssistantRule[]]
}
/** Which rules are on. */
export type AssistantRules = Record<AssistantRuleId, boolean>

export const assistantAreas: readonly AssistantArea[] = areas
export const assistantRuleIds: readonly AssistantRuleId[] = assistantAreas.flatMap(area =>
  area.rules.map(({ id }) => id)
)

export const isAssistantRule = (rule: string): rule is AssistantRuleId => assistantRuleIds.some(id => id === rule)

const ruleById = new Map(assistantAreas.flatMap(area => area.rules.map(rule => [rule.id, { rule, area }] as const)))
const entryOf = (id: AssistantRuleId) => ruleById.get(id)!

export const assistantRule = (id: AssistantRuleId): AssistantRule => entryOf(id).rule

/** Without this feature nothing that the rule is about works. */
export const featureOfRule = (id: AssistantRuleId) => entryOf(id).area.feature

/** Whether a rule is on and has an effect, which it has only together with the first one of its area. */
export const ruleAllows = (rules: AssistantRules, id: AssistantRuleId) =>
  rules[id] && rules[entryOf(id).area.rules[0].id]

const reaches = (level: AssistantLevel, rule: AssistantRule) =>
  assistantLevels.indexOf(level) >= assistantLevels.indexOf(rule.level)

/** The levels that differ in this area, lowest first. */
export const assistantLevelsOf = (area: AssistantArea): readonly AssistantLevel[] =>
  assistantLevels.filter(level => level === 'off' || area.rules.some(rule => rule.level === level))

export const withAssistantLevel = (
  area: AssistantArea,
  rules: AssistantRules,
  level: AssistantLevel
): AssistantRules => ({
  ...rules,
  ...Object.fromEntries(area.rules.map(rule => [rule.id, reaches(level, rule)]))
})

/** Turns one rule on or off. The first one of an area comes along with any other, and takes them all with it. */
export const withAssistantRule = (rules: AssistantRules, id: AssistantRuleId, allowed: boolean): AssistantRules => {
  const { area } = entryOf(id)
  const first = area.rules[0].id
  if (!allowed && id === first) return withAssistantLevel(area, rules, 'off')
  return { ...rules, [id]: allowed, ...(allowed && { [first]: true }) }
}

/** Areas that reach beyond the machines and workflows of one person. */
const sharedAreas: readonly AssistantAreaId[] = ['docker', 'host', 'admin']

const levelOfPreset = {
  look: id => (sharedAreas.includes(id) || id === 'ai' ? 'off' : 'view'),
  use: id => (sharedAreas.includes(id) || id === 'ai' ? 'off' : 'standard'),
  manage: id => (sharedAreas.includes(id) ? 'off' : 'full'),
  everything: () => 'full'
} as const satisfies Record<string, (area: AssistantAreaId) => AssistantLevel>

/** Where an administrator can start from. `manage` is what an installation has at first. */
export const assistantPresets = ['look', 'use', 'manage', 'everything'] as const
export type AssistantPreset = (typeof assistantPresets)[number]

export const rulesOfPreset = (preset: AssistantPreset): AssistantRules =>
  assistantAreas.reduce<AssistantRules>(
    (rules, area) => withAssistantLevel(area, rules, levelOfPreset[preset](area.id)),
    Object.fromEntries(assistantRuleIds.map(id => [id, false])) as AssistantRules
  )

export const defaultAssistantRules = rulesOfPreset('manage')

/** The shell rule that goes with each preset. */
export const shellOfPreset = {
  look: 'off',
  use: 'listed',
  manage: 'listed',
  everything: 'any'
} as const satisfies Record<AssistantPreset, string>

/** The area of each kind of machine. */
const areaOfTarget = {
  device: 'android',
  'external-device': 'phones',
  'virtual-machine': 'vm',
  'container-workspace': 'workspace',
  container: 'docker'
} as const satisfies Record<WorkflowTargetOffer, AssistantAreaId>

/** The rule without which an assistant neither sees nor uses machines of a kind. */
export const ruleOfTarget = (on: WorkflowTargetOffer): AssistantRuleId => `${areaOfTarget[on]}.read`

type Android = 'android' | 'phones'
type RuleOfStep = AssistantRuleId | ((on: WorkflowTargetOffer) => AssistantRuleId)

const isPhone = (on: WorkflowTargetOffer): Android => (on === 'external-device' ? 'phones' : 'android')
const onMachine =
  (rules: Record<'virtual-machine' | 'container-workspace' | 'container', AssistantRuleId>): RuleOfStep =>
  on =>
    on === 'container-workspace' || on === 'container' ? rules[on] : rules['virtual-machine']

const starts = onMachine({
  'virtual-machine': 'vm.start',
  'container-workspace': 'workspace.start',
  container: 'docker.power'
})
const stops = onMachine({
  'virtual-machine': 'vm.stop',
  'container-workspace': 'workspace.stop',
  container: 'docker.power'
})
const forcesOff = onMachine({
  'virtual-machine': 'vm.forceOff',
  'container-workspace': 'workspace.stop',
  container: 'docker.power'
})
const appsOf: RuleOfStep = on => `${isPhone(on)}.apps`
const removesApps: RuleOfStep = on => `${isPhone(on)}.removeApps`
const filesOf: RuleOfStep = on => `${isPhone(on)}.files`
const deletesFiles = (on: WorkflowTargetOffer): AssistantRuleId => `${isPhone(on)}.deleteFiles`

/** The rule of each step, besides the one of its machine. Steps without one only read the machine or wait. */
const ruleOfStep: Readonly<Record<string, RuleOfStep>> = {
  'screen.capture': 'screen.see',
  'screen.readText': 'screen.see',
  'screen.findText': 'screen.see',
  'screen.waitForText': 'screen.see',
  'screen.readUi': 'screen.see',
  'android.waitForText': 'screen.see',
  'android.assertTextExists': 'screen.see',
  'android.assertTextMissing': 'screen.see',
  'screen.tap': 'screen.input',
  'screen.swipe': 'screen.input',
  'screen.tapText': 'screen.input',
  'screen.typeText': 'screen.input',
  'mouse.click': 'screen.input',
  'mouse.scroll': 'screen.input',
  'keyboard.press': 'screen.input',
  'android.tap': 'screen.input',
  'android.tapText': 'screen.input',
  'android.swipe': 'screen.input',
  'android.key': 'screen.input',
  'android.viewerCommand': 'screen.input',
  'android.expandQuickSettings': 'screen.input',
  'android.collapsePanels': 'screen.input',
  'android.rotateDisplay': 'screen.input',
  'android.openSystemSettings': 'screen.input',
  'clipboard.read': 'screen.clipboard',
  'clipboard.write': 'screen.clipboard',
  'machine.start': starts,
  'machine.resume': starts,
  'machine.shutdown': stops,
  'machine.restart': stops,
  'machine.pause': stops,
  'machine.forceOff': forcesOff,
  'machine.reset': forcesOff,
  'machine.createSnapshot': 'vm.snapshot',
  'machine.revertSnapshot': 'vm.revert',
  'machine.deleteSnapshot': 'vm.revert',
  'android.readLog': on => `${isPhone(on)}.readLog`,
  'android.installApk': appsOf,
  'android.launchPackage': appsOf,
  'android.launchActivity': appsOf,
  'android.openLink': appsOf,
  'android.stopPackage': appsOf,
  'android.uninstallPackage': removesApps,
  'android.clearPackageData': removesApps,
  'android.pushFile': filesOf,
  'android.pullFile': filesOf,
  'android.listFiles': filesOf,
  'android.fileExists': filesOf,
  'assert.fileExists': filesOf,
  'android.deleteFile': deletesFiles,
  'android.network.allowCidr': 'android.network',
  'android.network.removeAllowedCidr': 'android.network',
  'android.network.clearAllowedCidrs': 'android.network',
  'android.network.setRestrictions': 'android.network',
  'android.network.resetPolicy': 'android.network',
  'android.network.setEgressGateway': 'android.network',
  'ai.run': 'ai.use',
  'vision.observe': 'ai.use',
  'vision.locate': 'ai.use',
  [workflowRunUses]: 'workflow.run'
}

/** Whether a step has a rule of its own. */
export const stepHasRule = (uses: string) => Object.hasOwn(ruleOfStep, uses)

/**
 * The rules that a step needs on a kind of machine, or without one. One that looks for something with an AI model needs
 * that as well. A management step has the rule of its action, which only the server knows.
 */
export const rulesOfStep = (
  step: { uses: string; with: Record<string, unknown> },
  on: WorkflowTargetOffer | null
): AssistantRuleId[] => {
  if (isManagementStep(step.uses)) throw new Error(`The rule of ${step.uses} is that of its action.`)
  const own = stepHasRule(step.uses) ? ruleOfStep[step.uses] : undefined
  const ruleHere = (rule: RuleOfStep) => (typeof rule === 'string' ? rule : on && rule(on))
  const needed = [
    on && ruleOfTarget(on),
    own && ruleHere(own),
    // It replaces a file of the same name without asking.
    step.uses === 'android.pushFile' && ruleHere(deletesFiles)
  ]
  return [
    ...new Set([
      ...needed.filter(rule => typeof rule === 'string'),
      ...(stepUsesAi({ id: '', ...step }) ? (['ai.use'] as const) : [])
    ])
  ]
}

/** What the rules before these were called, in the first form that they were stored in. */
const formerActions: Readonly<Record<string, readonly AssistantRuleId[]>> = {
  startMachines: ['vm.start', 'workspace.start', 'docker.power', 'android.power'],
  stopMachines: ['vm.stop', 'vm.forceOff', 'workspace.stop', 'docker.power', 'android.power'],
  takeSnapshots: ['vm.snapshot'],
  restoreSnapshots: ['vm.revert'],
  changeApps: ['android.apps', 'android.removeApps', 'phones.apps', 'phones.removeApps'],
  useFiles: ['android.files', 'android.deleteFiles', 'phones.files', 'phones.deleteFiles'],
  changeNetwork: ['android.network'],
  runWorkflows: ['workflow.run', 'workflow.triggers'],
  saveWorkflows: ['workflow.write', 'workflow.triggers', 'workflow.delete'],
  useAiProviders: ['ai.use']
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/**
 * The rules of a stored document. A rule that it does not know yet is on only when the default has it on and the
 * administrator left on everything of its level in the area, so that a new version never opens what somebody closed.
 */
export const storedRules = (stored: Readonly<Record<string, unknown>>, defaults: AssistantRules): AssistantRules => {
  const decided = (id: AssistantRuleId) => (typeof stored[id] === 'boolean' ? stored[id] : undefined)
  return Object.fromEntries(
    assistantAreas.flatMap(({ rules }) =>
      rules.map(rule => [
        rule.id,
        decided(rule.id) ??
          (defaults[rule.id] &&
            rules.every(other => other.level !== rule.level || !defaults[other.id] || decided(other.id) !== false) &&
            decided(rules[0].id) !== false)
      ])
    )
  ) as AssistantRules
}

/** The rules of a stored document, or those before it. */
export const normalizeAssistantRules = (
  stored: unknown,
  former: { actions: unknown; dockerContainers: boolean }
): AssistantRules => {
  if (!isRecord(stored)) {
    const actions = isRecord(former.actions) ? former.actions : {}
    const blocked = Object.entries(formerActions).flatMap(([action, ids]) => (actions[action] === false ? ids : []))
    return {
      ...defaultAssistantRules,
      // One switch for every token allowed assistants to read, start and stop containers too.
      ...(former.dockerContainers && { 'docker.read': true, 'docker.power': true }),
      ...Object.fromEntries(blocked.map(id => [id, false]))
    }
  }
  return storedRules(stored, defaultAssistantRules)
}
