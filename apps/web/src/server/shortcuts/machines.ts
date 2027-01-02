import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { getStoredAppIcons } from '@/server/app-icons/store'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadFeatureFlags, readWhileOn } from '@/server/orchestrator/features'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { isFeatureOffError, OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { compareAppNames } from '@/shared/model/applications/app-sort'
import { machineShortcutId, machineShortcutKey } from '@/shared/model/machine-shortcuts'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { remoteDesktopAddress } from '@/shared/model/machines/remote-desktop'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { personalShortcutUser } from './access'
import type {
  MachineShortcutKind,
  MachineShortcutTarget,
  ShortcutMachine,
  ShortcutMachines
} from '@/shared/contracts/workflow-shortcut'

type ShortcutAccount = Awaited<ReturnType<typeof personalShortcutUser>>

type KindRead = {
  machines: ShortcutMachine[]
  /** Some of the machines could not be read. */
  unread: boolean
  /** Whether a saved machine that is not listed may still be there. */
  mayExist: (target: MachineShortcutTarget) => boolean
}

const allOf = (machines: ShortcutMachine[]): KindRead => ({ machines, unread: false, mayExist: () => false })
const notRead: KindRead = { machines: [], unread: true, mayExist: () => true }

const describe = (name: string, facts: readonly (string | null | undefined)[]) =>
  facts.filter(fact => fact && fact !== name).join(' · ') || undefined

/** An administrator sees the machines of every account. */
const callerFor = (user: ShortcutAccount) => ({
  userId: user.ownerUserId,
  scope: user.isPlatformAdmin ? ('all' as const) : ('owner' as const),
  groupIds: user.groupIds
})

/** Names the other accounts that own machines, which only an administrator sees. */
const otherOwners = (user: ShortcutAccount, ownerIds: readonly (string | null)[]) => {
  const others = new Set(ownerIds.flatMap(id => (id && id !== user.ownerUserId ? [id] : [])))
  const names = getVisibleOwnerDisplayNames(user, [...others])
  return (ownerId: string | null) => (ownerId ? names.get(ownerId) : undefined)
}

const readManaged = async (user: ShortcutAccount) => {
  const devices = (await listApplicationGallery(user)).filter(
    ({ status }) => status !== 'removing' && status !== 'removed'
  )
  const icons = await getStoredAppIcons(devices.map(({ id }) => id))
  return allOf(
    devices.map(({ id, name, apkLabel, ownerUserId, ownerDisplayName }) => ({
      target: { kind: 'managed', targetDeviceId: id },
      name,
      description: describe(name, [apkLabel, ownerUserId === user.ownerUserId ? null : ownerDisplayName]),
      picture: { icon: icons.get(id) }
    }))
  )
}

/** An account without a permission for external devices still sees those it registered. USB is for administrators. */
const readExternal = async (user: ShortcutAccount) => {
  const { ownerUserId: userId, isPlatformAdmin: administrator } = user
  const devices = (await externalDeviceClient.list({ userId, administrator })).filter(({ transport, ownerUserId }) =>
    transport === 'usb' ? administrator && ownerUserId === userId : administrator || ownerUserId === userId
  )
  const ownerOf = otherOwners(
    user,
    devices.map(device => device.ownerUserId)
  )
  return allOf(
    devices.map(({ id, name, ownerUserId, transport, connection }) => ({
      target: { kind: 'external', targetDeviceId: id },
      name,
      description: describe(name, [connection.profile?.model, transport.toUpperCase(), ownerOf(ownerUserId)])
    }))
  )
}

const readVirtualMachines = async (user: ShortcutAccount): Promise<KindRead> => {
  const { hosts, machines } = await orchestratorVirtualMachinesClient.listMachines(callerFor(user))
  // As on the Machines page, one that nobody owns is only among those under Administration.
  const owned = machines.filter(machine => machine.ownerUserId !== null)
  const ownerOf = otherOwners(
    user,
    owned.map(machine => machine.ownerUserId)
  )
  const hostNames = new Map(hosts.map(host => [host.hostId, host.name]))
  const unread = hosts.filter(host => !host.available)
  return {
    machines: owned.map(machine => {
      const { hostId, uuid, icon, osIcon, color, ownerUserId } = machine
      const name = virtualMachineName(machine)
      return {
        target: { kind: 'virtual-machine', hostId, uuid },
        name,
        description: describe(name, [hostNames.get(hostId), ownerOf(ownerUserId)]),
        picture: { icon: icon ?? osIcon, color }
      }
    }),
    unread: unread.some(({ state }) => state !== 'disabled' && state !== 'not-enrolled'),
    mayExist: target => target.kind === 'virtual-machine' && unread.some(({ hostId }) => hostId === target.hostId)
  }
}

const readContainers = async (user: ShortcutAccount) => {
  const list = await containerWorkspacesClient.list(callerFor(user))
  const workspaces = list.workspaces.filter(({ state }) => state !== 'removing')
  const ownerOf = otherOwners(
    user,
    workspaces.map(workspace => workspace.ownerUserId)
  )
  return allOf(
    workspaces.map(({ id, name, color, ownerUserId, template, image }) => ({
      target: { kind: 'container-workspace', id },
      name,
      description: describe(name, [template?.name ?? image.name, ownerOf(ownerUserId)]),
      picture: { imageId: image.id, color }
    }))
  )
}

const readRemotes = async (user: ShortcutAccount) => {
  const { remoteDesktops } = await remoteDesktopsClient.list(callerFor(user))
  const ownerOf = otherOwners(
    user,
    remoteDesktops.map(desktop => desktop.ownerUserId)
  )
  return allOf(
    remoteDesktops.map(desktop => ({
      target: { kind: 'remote-desktop', id: desktop.id },
      name: desktop.name,
      description: describe(desktop.name, [
        `${desktop.protocol.toUpperCase()} · ${remoteDesktopAddress(desktop)}`,
        ownerOf(desktop.ownerUserId)
      ]),
      picture: { color: desktop.color }
    }))
  )
}

type Source = {
  /** The name that shortcuts store for the kind. */
  kind: MachineShortcutKind
  /** Permission only, so an account that lost it does not see what it saved, not even while nothing answers. */
  allowed: (user: ShortcutAccount) => boolean
  read: (user: ShortcutAccount) => Promise<KindRead>
}

/** Every kind of machine. A new one has to say here how shortcuts read it. */
const sources: Record<MachineKindId, Source> = {
  android: { kind: 'managed', allowed: () => true, read: readManaged },
  external: { kind: 'external', allowed: () => true, read: readExternal },
  'virtual-machine': {
    kind: 'virtual-machine',
    allowed: user => virtualMachineAbilities(user.permissions, user.isPlatformAdmin).view,
    read: readVirtualMachines
  },
  'container-workspace': {
    kind: 'container-workspace',
    allowed: user => containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).view,
    read: readContainers
  },
  'remote-desktop': {
    kind: 'remote-desktop',
    allowed: user => remoteDesktopAbilities(user.permissions, user.isPlatformAdmin).view,
    read: readRemotes
  }
}

const isRefused = (error: unknown) =>
  isFeatureOffError(error) || (error instanceof OrchestratorRequestError && error.status === 403)

/**
 * The machines of one kind that the account may open: none without the permission or while the feature is off. A kind
 * that does not answer never holds up the others.
 */
const readKind = async (user: ShortcutAccount, id: MachineKindId): Promise<KindRead> => {
  const { allowed, read } = sources[id]
  if (!allowed(user)) return allOf([])
  // Without the manifest nothing says that the feature is off.
  const off = (await loadFeatureFlags()) ? allOf([]) : notRead
  try {
    return await readWhileOn(machineKinds[id].feature, () => read(user), off)
  } catch (error) {
    unstable_rethrow(error)
    return isRefused(error) ? allOf([]) : notRead
  }
}

/** Adds the end of the id where two machines of a kind would read alike. */
const toldApart = (machines: readonly ShortcutMachine[]) => {
  const textOf = ({ name, description }: ShortcutMachine) => `${name}\n${description ?? ''}`.toLocaleLowerCase()
  const byText = Map.groupBy(machines, textOf)
  return machines.map(machine =>
    byText.get(textOf(machine))?.length === 1
      ? machine
      : {
          ...machine,
          description: describe(machine.name, [machine.description, machineShortcutId(machine.target).slice(-8)])
        }
  )
}

const byName = (left: ShortcutMachine, right: ShortcutMachine) =>
  compareAppNames(
    { id: machineShortcutKey(left.target), name: left.name },
    { id: machineShortcutKey(right.target), name: right.name }
  )

/** The machines that shortcuts can open, of these kinds or of all. */
export async function readShortcutMachines(user: ShortcutAccount, kinds?: ReadonlySet<MachineShortcutKind>) {
  const wanted = (Object.keys(sources) as MachineKindId[])
    .filter(id => !kinds || kinds.has(sources[id].kind))
    .toSorted((left, right) => machineKinds[left].order - machineKinds[right].order)
  const reads = await Promise.all(wanted.map(id => readKind(user, id)))
  const byKey = new Map(
    reads.flatMap(({ machines }) => machines.map(machine => [machineShortcutKey(machine.target), machine] as const))
  )
  const readOf = new Map(wanted.map((id, index) => [sources[id].kind, reads[index]]))
  return {
    /** For a picker, by kind in the order of the New machine page. */
    options: (): ShortcutMachines => ({
      machines: reads.flatMap(({ machines }) => toldApart(machines).toSorted(byName)),
      unread: wanted.flatMap((id, index) => (reads[index].unread ? [sources[id].kind] : []))
    }),
    find: (target: MachineShortcutTarget) => byKey.get(machineShortcutKey(target)),
    /** Whether a machine that is not found may still be there, because it could not be read. */
    mayExist: (target: MachineShortcutTarget) => readOf.get(target.kind)?.mayExist(target) ?? false
  }
}
