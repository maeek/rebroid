import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { assistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { tokenMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import {
  listExternalWorkflowDevices,
  readVisibleContainerWorkspaces,
  readVisibleVirtualMachines
} from '@/server/orchestrator/automations/workflow-device-options'
import { readWhileOn } from '@/server/orchestrator/features'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { closest } from './closest'
import { machineIdOf } from './machine-id'
import { asRead, oneLine } from './render'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { HostReadStatus } from '@rebroid/core/virtual-machines/common'

export type NamedMachine = { name: string; target: WorkflowTargetRef }

const refused = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

/**
 * The one machine with this name or id. A name counts only when it is exact and no other machine has it at this
 * moment, because what follows may delete the machine. Names that read the same count as the same, since the assistant
 * cannot tell them apart. An id comes first: nobody can choose one.
 */
export const machineNamed = <Machine extends NamedMachine>(
  machines: readonly Machine[],
  wanted: string,
  unread: readonly string[] = [],
  what = 'machine'
): Machine => {
  const byId = machines.find(({ target }) => machineIdOf(target) === wanted)
  if (byId) return byId
  const named = machines.filter(({ name }) => asRead(name) === asRead(wanted))
  const ids = named.map(({ target }) => machineIdOf(target)).join(', ')
  if (named.length > 1)
    throw refused(
      `${named.length} machines have this name. Send the id of the one you mean: ${ids}. To tell them apart, list them with detail "full".`
    )
  // Another machine with the name could be among those that did not answer.
  if (unread.length > 0)
    throw refused(
      `Not every machine could be read (${unread.join(', ')}), so a name may not be unique. ${ids ? `Send the id ${ids} if you mean that one.` : 'Send an id, or try again.'}`
    )
  if (named.length === 1) return named[0]
  const names = closest([...new Set(machines.map(({ name }) => name))], wanted)
  throw refused(
    `No ${what} has this name or id. ${names.length > 0 ? `The closest: ${names.map(name => JSON.stringify(name)).join(', ')}.` : 'See list_machines for its type.'}`
  )
}

/** The list, or an error where the read hides that it failed. A list that is not whole finds no unique name. */
export const unlessUnread = <List>(list: List | null) => {
  if (list === null)
    throw new PublicActionError('The machines could not be read. Try again.', {
      code: 'upstream_unavailable',
      status: 503
    })
  return list
}

/** No machine of these can be used, so nobody means one. */
const unusedStates: readonly HostReadStatus['state'][] = ['disabled', 'not-enrolled', 'unsupported']

/** Hosts of virtual machines that were never read since Rebroid started: a name could be there as well. */
export const unreadHosts = (hosts: readonly HostReadStatus[]) =>
  hosts
    .filter(({ available, state }) => !available && !unusedStates.includes(state))
    .map(({ name }) => `virtual machines on ${oneLine(name)}`)

/** None while Android is off, when nothing answers for them. */
export const readDeviceRows = (actor: ApiTokenActor) =>
  readWhileOn('feature.android', () => listApplicationGallery(actor), [])

type KnownMachine = NamedMachine & { ownerUserId: string | null }
type Kind = {
  /** What a refusal calls it: an action for devices of Rebroid does not find a connected phone. */
  what: string
  /** What lets a token list machines of the kind. */
  scope: ApiTokenScope
  rule: AssistantRuleId
  read: (actor: ApiTokenActor) => Promise<{ machines: KnownMachine[]; unread?: string[] }>
}

/** Machines as the actions see them: also those of others, for an administrator. */
const kinds: Partial<Record<WorkflowTargetOffer, Kind>> = {
  device: {
    what: 'Android device that Rebroid runs',
    scope: 'apps:read',
    rule: 'android.read',
    read: async actor => ({
      machines: (await readDeviceRows(actor)).map(({ id, name, ownerUserId }) => ({
        name,
        ownerUserId,
        target: { kind: 'device', id }
      }))
    })
  },
  'external-device': {
    what: 'connected phone',
    scope: 'devices:read',
    rule: 'phones.read',
    read: async actor => ({
      machines: (await listExternalWorkflowDevices(actor)).map(({ id, name, ownerUserId }) => ({
        name,
        ownerUserId,
        target: { kind: 'device', id }
      }))
    })
  },
  'virtual-machine': {
    what: 'virtual machine',
    scope: 'virtual-machines:read',
    rule: 'vm.read',
    read: async actor => {
      const { hosts, machines } = unlessUnread(await readVisibleVirtualMachines(actor))
      return {
        machines: machines.map(machine => ({
          name: virtualMachineName(machine),
          ownerUserId: machine.ownerUserId,
          target: { kind: 'virtual-machine', hostId: machine.hostId, uuid: machine.uuid.toLowerCase() }
        })),
        unread: unreadHosts(hosts)
      }
    }
  },
  'container-workspace': {
    what: 'container workspace',
    scope: 'container-workspaces:read',
    rule: 'workspace.read',
    read: async actor => ({
      machines: unlessUnread(await readVisibleContainerWorkspaces(actor)).map(({ id, name, ownerUserId }) => ({
        name,
        ownerUserId,
        target: { kind: 'container-workspace', id }
      }))
    })
  }
}

/**
 * The machine that an action is about, by its name or id. It only finds the id: the action checks the rest as if the
 * assistant had sent that. A token learns no name that it could not list. list_machines shows only the machines of the
 * account, so a name that now leads to one of another account is not enough to lose its data.
 */
export const actionMachine = async (
  actor: ApiTokenActor,
  type: WorkflowTargetOffer,
  wanted: string,
  losesData = false
) => {
  const kind = kinds[type]
  if (!kind) throw refused('This action takes no machine.')
  const lists = actor.scopes.includes(kind.scope) && assistantMay(actor, kind.rule)
  if (!lists && !tokenMayUseKind(actor, type === 'external-device' ? 'device' : type))
    throw refused(
      `Send params: to find a machine by name, this token needs the scope ${kind.scope} and the rule for it.`
    )
  const { machines, unread } = await kind.read(actor)
  const { target, ownerUserId } = machineNamed(
    lists ? machines : machines.filter(machine => machine.ownerUserId === actor.ownerUserId),
    wanted,
    unread,
    kind.what
  )
  const id = machineIdOf(target)
  if (losesData && ownerUserId !== actor.ownerUserId && wanted !== id)
    throw refused(`This machine does not belong to your account. Send its id if you mean it: ${id}.`)
  return target
}
