import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { ruleAllows, ruleOfTarget, rulesOfStep, type AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import { withinLimits } from '@/shared/model/settings/own-assistant-limits'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

/** Who acts: the account, whose own limits hold for its assistants, and what its token may do. */
export type AssistantSubject = { ownerUserId: string; scopes?: readonly ApiTokenScope[] }
type Step = Parameters<typeof rulesOfStep>[0]

/** How a refusal names what is not allowed to the assistant. */
const words: Record<AssistantRuleId, string> = {
  'screen.see': 'see the screens of machines',
  'screen.input': 'click and type on machines',
  'screen.clipboard': 'use the clipboard of machines',
  'android.read': 'use Android devices',
  'android.readLog': 'read the log of Android devices',
  'android.power': 'start or stop Android devices',
  'android.apps': 'install or launch apps on Android devices',
  'android.files': 'use the files of Android devices',
  'android.create': 'create Android devices',
  'android.update': 'change Android devices',
  'android.network': 'change the network access of Android devices',
  'android.removeApps': 'remove or clear apps on Android devices',
  'android.deleteFiles': 'delete or overwrite files on Android devices',
  'android.delete': 'recreate or delete Android devices',
  'phones.read': 'use connected phones',
  'phones.readLog': 'read the log of connected phones',
  'phones.connect': 'connect or disconnect phones',
  'phones.apps': 'install or launch apps on connected phones',
  'phones.files': 'use the files of connected phones',
  'phones.enroll': 'add, remember or forget phones',
  'phones.removeApps': 'remove or clear apps on connected phones',
  'phones.deleteFiles': 'delete or overwrite files on connected phones',
  'vm.read': 'use virtual machines',
  'vm.start': 'start virtual machines',
  'vm.stop': 'shut down, restart or pause virtual machines',
  'vm.snapshot': 'take snapshots of virtual machines',
  'vm.create': 'create virtual machines',
  'vm.setUp': 'change the details, owner, autostart or console of virtual machines',
  'vm.update': 'change the hardware or disks of virtual machines',
  'vm.forceOff': 'force off or reset virtual machines',
  'vm.revert': 'revert to or delete snapshots of virtual machines',
  'vm.delete': 'delete virtual machines',
  'vm.templates': 'change the templates of virtual machines',
  'workspace.read': 'use container workspaces',
  'workspace.create': 'create container workspaces',
  'workspace.start': 'start container workspaces',
  'workspace.stop': 'stop or restart container workspaces',
  'workspace.update': 'change container workspaces',
  'workspace.delete': 'reset or delete container workspaces',
  'workspace.templates': 'change the templates or image registries of container workspaces',
  'remote.read': 'see saved remote desktops',
  'remote.write': 'save remote desktops',
  'remote.delete': 'delete saved remote desktops',
  'apk.read': 'see the APK library',
  'apk.upload': 'upload APKs',
  'apk.review': 'block or unblock APKs',
  'apk.delete': 'delete APKs',
  'workflow.read': 'see workflows and their runs',
  'workflow.run': 'run or cancel saved workflows',
  'workflow.write': 'save workflows',
  'workflow.triggers': 'change schedules, webhooks or shortcuts',
  'workflow.delete': 'delete workflows',
  'ai.use': 'use the AI providers of Rebroid',
  'docker.read': 'use Docker containers',
  'docker.power': 'start, stop or restart Docker containers',
  'docker.update': 'pull images or update Docker containers',
  'docker.write': 'create or change Docker containers, connect networks or build images',
  'docker.remove': 'remove Docker containers or images',
  'docker.removeData': 'remove Docker networks or volumes',
  'host.read': 'see hosts',
  'host.reconnect': 'reconnect hosts',
  'host.write': 'add hosts, or change them, their storage or their networks',
  'host.remove': 'remove hosts, their storage or their networks',
  'admin.read': 'see users, settings or the audit log',
  'admin.backup': 'make backups',
  'admin.maintenance': 'run or change maintenance tasks',
  'admin.users': 'create or change users and groups',
  'admin.settings': 'change the settings of Rebroid',
  'admin.features': 'turn features on or off, or change what remote desktops can reach',
  'admin.delete': 'delete users, groups, backups, alert destinations or egress gateways'
}

/** Whether a token is one of an assistant, which the rules are for. People and other tokens have no such rules. */
export const isAssistant = (scopes: AssistantSubject['scopes']) => Boolean(scopes?.includes('machines:control'))

/** The rules of the administrator, and what the person's own limits leave of them. */
export const rulesForAssistantsOf = ({ ownerUserId }: AssistantSubject) => {
  const administrator = readAccessRules()
  return { administrator, effective: withinLimits(administrator, readOwnAssistantLimits(ownerUserId)) }
}

/** Where both kinds of limits are changed. */
export const limitsPlace = 'Automations → MCP → Tool access'

/** The first of the rules that is off for the assistants of this person, and whose limit that is. */
const blockedOf = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  if (!isAssistant(subject.scopes)) return undefined
  const { administrator, effective } = rulesForAssistantsOf(subject)
  const rule = needed.find(id => !ruleAllows(effective.assistantRules, id))
  return rule && { rule, byAdministrator: !ruleAllows(administrator.assistantRules, rule) }
}

const refuse = (subject: AssistantSubject, needed: readonly AssistantRuleId[]) => {
  const blocked = blockedOf(subject, needed)
  if (!blocked) return
  const { rule, byAdministrator } = blocked
  const what = `${words[rule]} (${rule})`
  throw forbiddenError(
    byAdministrator
      ? `The administrator does not let AI assistants ${what}. Administrators change this under ${limitsPlace}.`
      : `Your own limits do not let your AI assistants ${what}. You change them in the console under ${limitsPlace}.`
  )
}

export const assistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => !blockedOf(subject, [rule])

/** For a list of the steps that an assistant may use on a kind of machine. */
export const assistantMayUseStep = (subject: AssistantSubject, uses: string, on: WorkflowTargetOffer) =>
  !blockedOf(subject, rulesOfStep({ uses, with: {} }, on))

/** Whether an assistant may see and use machines of a kind at all. */
export const assistantMayUseTarget = (subject: AssistantSubject, on: WorkflowTargetOffer) =>
  !blockedOf(subject, [ruleOfTarget(on)])

/**
 * Holds a token that controls machines, as an AI assistant does, to what the administrator and its owner allow. It
 * covers every way such a token has to do it, so that nothing is possible in a workflow or over the public API that is
 * refused as a step.
 */
export const assertAssistantMay = (subject: AssistantSubject, rule: AssistantRuleId) => refuse(subject, [rule])

export const assertAssistantTarget = (subject: AssistantSubject, on: WorkflowTargetOffer) =>
  refuse(subject, [ruleOfTarget(on)])

export const assertAssistantStep = (subject: AssistantSubject, step: Step, on: WorkflowTargetOffer) =>
  refuse(subject, rulesOfStep(step, on))
