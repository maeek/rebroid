/**
 * The optional fields that people set most on a common step. The form shows them right away, before anybody opens
 * "More options".
 */
const shownFields: Readonly<Partial<Record<string, readonly string[]>>> = {
  'rebroid.android.create': ['apk', 'memoryLimitMb', 'inactivityTimeoutSeconds'],
  'rebroid.android.update': ['name', 'memoryLimitMb', 'cpuLimitCpus', 'inactivityTimeoutSeconds'],
  'rebroid.android.setNetworkPolicy': ['networkPolicyEnabled', 'networkPolicyAllowInternet', 'networkPolicyAllowCidrs'],
  'rebroid.android.setEgressGateway': ['gateway'],
  'rebroid.vm.createFromTemplate': ['displayName', 'start'],
  'rebroid.vm.createSnapshot': ['description'],
  'rebroid.vm.updateDetails': ['displayName', 'note', 'tags', 'icon', 'color'],
  'rebroid.vm.delete': ['disks', 'forceOff'],
  'rebroid.vm.list': ['state', 'host', 'search'],
  'rebroid.workspace.start': ['clean'],
  'rebroid.docker.pullImage': ['host'],
  'rebroid.workspace.delete': ['deleteHome'],
  'rebroid.docker.listContainers': ['state', 'host', 'search'],
  'rebroid.docker.removeContainer': ['force'],
  'rebroid.docker.getContainerLogs': ['lines'],
  'rebroid.docker.runCleanUp': ['containers', 'images', 'networks', 'volumes', 'buildCache'],
  'rebroid.schedule.create': ['target', 'enabled'],
  'rebroid.schedule.update': ['enabled', 'triggerConfig', 'target'],
  'rebroid.webhook.addListener': ['target'],
  'rebroid.backup.create': ['passphrase'],
  'rebroid.notification.send': ['title'],
  'rebroid.user.create': ['name', 'groups'],
  'rebroid.user.update': ['name', 'groups', 'disabled'],
  'rebroid.remote.create': ['port'],
  'workflow.run': ['machine', 'inputs']
}

export const isShownField = (uses: string, key: string) => shownFields[uses]?.includes(key) ?? false

/** These have more fields than fit beside the canvas, so the inspector sums them up and a dialog has the form. */
const wideForms = new Set([
  'rebroid.vm.create',
  'rebroid.vm.createTemplate',
  'rebroid.vm.updateTemplate',
  'rebroid.vm.updateTuning',
  'rebroid.vm.updateHardware',
  'rebroid.docker.editContainer',
  'rebroid.docker.copyContainer',
  'rebroid.workspace.createTemplate',
  'rebroid.workspace.updateTemplate',
  'rebroid.hostNetwork.update'
])

export const hasWideForm = (uses: string) => wideForms.has(uses)

/** The hardware of an ordinary machine. Where its disk comes from and its network are for the person to say. */
const ordinaryMachine = {
  osPreset: 'ubuntu',
  vcpus: 2,
  memoryMib: 4096,
  firmware: 'uefi',
  tpm: false,
  cpuMode: 'host-model',
  diskBus: 'virtio',
  nicModel: 'virtio',
  video: 'virtio',
  sound: false,
  guestAgent: true,
  clock: 'utc',
  hyperv: false,
  autostart: false,
  cdrom: null
}

const startingInputs: Readonly<Partial<Record<string, Readonly<Record<string, unknown>>>>> = {
  'rebroid.vm.create': { recipe: ordinaryMachine, start: true },
  'rebroid.vm.createFromTemplate': { start: true },
  'rebroid.vm.createTemplate': { recipe: ordinaryMachine, enabled: true },
  'rebroid.vm.import': { start: false },
  'rebroid.hostNetwork.create': { autostart: true, start: true },
  'rebroid.storagePool.create': { autostart: true, start: true },
  'rebroid.backup.create': { includeUploads: true }
}

/** What a new step has before anybody fills it in. A switch starts as it does in the dialogs of the console. */
export const startingInput = (uses: string): Record<string, unknown> => structuredClone({ ...startingInputs[uses] })
