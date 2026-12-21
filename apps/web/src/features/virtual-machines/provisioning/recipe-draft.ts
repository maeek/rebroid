import { gib } from '@/shared/model/virtual-machines/new-machine'
import type {
  VirtualMachineCreationOptions,
  VirtualMachineOsPreset,
  VirtualMachineOsPresetId,
  VirtualMachineRecipe,
  VirtualMachineVolume
} from '@/shared/contracts/virtual-machines'

export type MachineSize = 'small' | 'medium' | 'large' | 'custom'
export type DiskSource = 'new' | 'clone' | 'existing' | 'none'

/**
 * What the new-machine form edits. Choices a person makes in words (a size, where the disk comes from) stay as such,
 * and `recipeOf` turns them into the recipe the orchestrator reads. Volumes are `pool/volume` keys.
 */
export type RecipeDraft = {
  osPreset: VirtualMachineOsPresetId
  size: MachineSize
  vcpus: number
  memoryMib: number
  disk: {
    source: DiskSource
    poolUuid: string
    sizeGib: number
    /** The volume a clone copies, or the existing volume to use. */
    volume: string | null
    mode: 'copy' | 'linked'
    /** Grow a clone to `sizeGib` instead of keeping its source's size. */
    grow: boolean
  }
  cdrom: string | null
  /** `network:<name>`, `bridge:<name>` or null for no network card. */
  network: string | null
  /** The IPv4 address the network always gives the machine, or null for any address. Machines only. */
  fixedIp: string | null
  /** The card's MAC address as typed; empty lets it be generated. Machines only. */
  mac: string
  firmware: VirtualMachineRecipe['firmware']
  tpm: boolean
  cpuMode: VirtualMachineRecipe['cpuMode']
  diskBus: VirtualMachineRecipe['diskBus']
  nicModel: VirtualMachineRecipe['nicModel']
  video: VirtualMachineRecipe['video']
  clock: VirtualMachineRecipe['clock']
  hyperv: boolean
  guestAgent: boolean
  sound: boolean
  autostart: boolean
}

export const volumeKey = (poolUuid: string, name: string) => `${poolUuid}/${name}`

const splitVolumeKey = (key: string) => {
  const slash = key.indexOf('/')
  return { poolUuid: key.slice(0, slash), volume: key.slice(slash + 1) }
}

/** Installation images: what a CD drive can hold. */
export const installImages = (volumes: readonly VirtualMachineVolume[]) =>
  volumes.filter(volume => volume.format === 'iso' || volume.name.toLowerCase().endsWith('.iso'))

/** Disk images a new machine can copy or use: everything that is not an installation image. */
export const diskImages = (volumes: readonly VirtualMachineVolume[]) =>
  volumes.filter(volume => !installImages([volume]).length)

/** The three sizes offered beside custom, scaled around the system's recommended hardware. */
export const sizesFor = (preset: Pick<VirtualMachineOsPreset, 'defaults' | 'minimum'>) => ({
  small: {
    vcpus: Math.max(1, Math.floor(preset.defaults.vcpus / 2)),
    memoryMib: Math.max(preset.minimum.memoryMib, preset.defaults.memoryMib / 2)
  },
  medium: { vcpus: preset.defaults.vcpus, memoryMib: preset.defaults.memoryMib },
  large: { vcpus: preset.defaults.vcpus * 2, memoryMib: preset.defaults.memoryMib * 2 }
})

/** The size whose hardware matches, or custom. */
const sizeOf = (preset: Pick<VirtualMachineOsPreset, 'defaults' | 'minimum'>, vcpus: number, memoryMib: number) => {
  const sizes = sizesFor(preset)
  for (const size of ['small', 'medium', 'large'] as const) {
    if (sizes[size].vcpus === vcpus && sizes[size].memoryMib === memoryMib) return size
  }
  return 'custom'
}

const defaultNetwork = (options: Pick<VirtualMachineCreationOptions, 'networks'>) => {
  const active = options.networks.filter(network => network.state === 'active')
  const network = active.find(item => item.name === 'default') ?? active[0]
  return network ? `network:${network.name}` : null
}

/** The pool a new disk goes to: `default` when the host has it, else the one with the most free space. */
const defaultPool = (options: Pick<VirtualMachineCreationOptions, 'pools'>) =>
  options.pools.find(pool => pool.name === 'default') ??
  [...options.pools].sort((a, b) => b.availableBytes - a.availableBytes)[0]

/** Applies a system's recommended hardware, keeping the disk, image and network already chosen. */
export const withPreset = (draft: RecipeDraft, preset: VirtualMachineOsPreset): RecipeDraft => {
  const { defaults } = preset
  return {
    ...draft,
    osPreset: preset.id,
    size: 'medium',
    vcpus: defaults.vcpus,
    memoryMib: defaults.memoryMib,
    disk: { ...draft.disk, sizeGib: defaults.diskGib },
    firmware: defaults.firmware,
    tpm: defaults.tpm,
    diskBus: defaults.diskBus,
    nicModel: defaults.nicModel,
    video: defaults.video,
    clock: defaults.clock,
    hyperv: defaults.hyperv,
    guestAgent: defaults.guestAgent,
    sound: defaults.sound
  }
}

/** A first draft for a host: Ubuntu-sized, a new disk in the default pool, the default network. */
export const initialDraft = (
  options: VirtualMachineCreationOptions,
  osPreset?: VirtualMachineOsPresetId
): RecipeDraft => {
  const preset = options.presets.find(item => item.id === (osPreset ?? 'ubuntu')) ?? options.presets[0]
  const pool = defaultPool(options)
  const base: RecipeDraft = {
    osPreset: preset.id,
    size: 'medium',
    vcpus: 0,
    memoryMib: 0,
    disk: { source: 'new', poolUuid: pool?.uuid ?? '', sizeGib: 0, volume: null, mode: 'linked', grow: false },
    cdrom: null,
    network: defaultNetwork(options),
    firmware: 'uefi',
    tpm: false,
    cpuMode: options.capabilities.cpuModes[0] ?? 'host-model',
    diskBus: 'virtio',
    nicModel: 'virtio',
    video: 'virtio',
    clock: 'utc',
    hyperv: false,
    guestAgent: true,
    fixedIp: null,
    mac: '',
    sound: false,
    autostart: false
  }
  return withPreset(base, preset)
}

/** A draft from a stored recipe, to edit a template. */
export const draftOf = (recipe: VirtualMachineRecipe, options: VirtualMachineCreationOptions): RecipeDraft => {
  const pool = defaultPool(options)
  const preset = options.presets.find(item => item.id === recipe.osPreset) ?? options.presets[0]
  const disk = recipe.disk
  let source: DiskSource = 'none'
  if (disk) source = disk.kind
  let volume: string | null = null
  if (disk?.kind === 'clone' && disk.from) volume = volumeKey(disk.from.poolUuid, disk.from.volume)
  if (disk?.kind === 'existing' && disk.volume) volume = volumeKey(disk.poolUuid, disk.volume)
  const sizeBytes = disk?.sizeBytes ?? null
  return {
    osPreset: recipe.osPreset,
    size: sizeOf(preset, recipe.vcpus, recipe.memoryMib),
    vcpus: recipe.vcpus,
    memoryMib: recipe.memoryMib,
    disk: {
      source,
      poolUuid: disk?.poolUuid ?? pool?.uuid ?? '',
      sizeGib: sizeBytes ? Math.round(sizeBytes / gib) : preset.defaults.diskGib,
      volume,
      mode: disk?.mode ?? 'linked',
      grow: disk?.kind === 'clone' && sizeBytes !== null
    },
    cdrom: recipe.cdrom ? volumeKey(recipe.cdrom.poolUuid, recipe.cdrom.volume) : null,
    network: recipe.network ? `${recipe.network.kind}:${recipe.network.name}` : null,
    firmware: recipe.firmware,
    tpm: recipe.tpm,
    cpuMode: recipe.cpuMode,
    diskBus: recipe.diskBus,
    nicModel: recipe.nicModel,
    video: recipe.video,
    clock: recipe.clock,
    hyperv: recipe.hyperv,
    guestAgent: recipe.guestAgent,
    sound: recipe.sound,
    autostart: recipe.autostart,
    fixedIp: recipe.network?.fixedIp ?? null,
    mac: recipe.network?.mac ?? ''
  }
}

const recipeDisk = (disk: RecipeDraft['disk']): VirtualMachineRecipe['disk'] => {
  if (disk.source === 'none') return null
  if (disk.source === 'new') {
    return { kind: 'new', poolUuid: disk.poolUuid, sizeBytes: disk.sizeGib * gib, format: 'qcow2' }
  }
  if (!disk.volume) return null
  const from = splitVolumeKey(disk.volume)
  if (disk.source === 'existing') return { kind: 'existing', poolUuid: from.poolUuid, volume: from.volume }
  return {
    kind: 'clone',
    // A linked clone's overlay must live beside its base image; a copy may go anywhere.
    poolUuid: disk.mode === 'linked' ? from.poolUuid : disk.poolUuid,
    from,
    mode: disk.mode,
    sizeBytes: disk.grow ? disk.sizeGib * gib : null
  }
}

/** The kind and name of the draft's network, or null for no network card. */
export const networkChoice = (network: string | null) => {
  if (!network) return null
  const colon = network.indexOf(':')
  const kind: 'network' | 'bridge' = network.slice(0, colon) === 'bridge' ? 'bridge' : 'network'
  return { kind, name: network.slice(colon + 1) }
}

const recipeNetwork = (draft: RecipeDraft, forTemplate: boolean): VirtualMachineRecipe['network'] => {
  const choice = networkChoice(draft.network)
  if (!choice) return null
  // Every machine from a template needs addresses of its own.
  if (forTemplate) return choice
  const fixedIp = choice.kind === 'network' && draft.fixedIp?.trim() ? draft.fixedIp.trim() : null
  return { ...choice, fixedIp, mac: draft.mac.trim().toLowerCase() || null }
}

const ipv4Of = (text: string) => {
  const parts = text.trim().split('.')
  if (parts.length !== 4 || parts.some(part => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) return null
  return parts.reduce((value, part) => value * 256 + Number(part), 0)
}

const macPattern = /^[0-9a-f][02468ace](:[0-9a-f]{2}){5}$/i

/** Whether `ip` is a usable address on a network: inside its IPv4 subnet, neither the network's own nor its broadcast. */
const fixedIpProblem = (
  ip: string,
  network: VirtualMachineCreationOptions['networks'][number] | undefined
): 'fixedIpInvalid' | 'fixedIpOutside' | null => {
  const value = ipv4Of(ip)
  if (value === null) return 'fixedIpInvalid'
  const range = network?.ipRanges.find(candidate => candidate.family === 'ipv4' && candidate.prefix !== null)
  const gateway = range ? ipv4Of(range.address) : null
  if (!range || gateway === null || range.prefix === null) return null
  const size = 2 ** (32 - range.prefix)
  const base = Math.floor(gateway / size) * size
  const inside = value > base && value < base + size - 1 && value !== gateway
  return inside ? null : 'fixedIpOutside'
}

export const recipeOf = (
  draft: RecipeDraft,
  { forTemplate = false }: { forTemplate?: boolean } = {}
): VirtualMachineRecipe => ({
  osPreset: draft.osPreset,
  vcpus: draft.vcpus,
  memoryMib: draft.memoryMib,
  firmware: draft.firmware,
  tpm: draft.tpm,
  cpuMode: draft.cpuMode,
  diskBus: draft.diskBus,
  nicModel: draft.nicModel,
  video: draft.video,
  sound: draft.sound,
  guestAgent: draft.guestAgent,
  clock: draft.clock,
  hyperv: draft.hyperv,
  disk: recipeDisk(draft.disk),
  cdrom: draft.cdrom ? splitVolumeKey(draft.cdrom) : null,
  network: recipeNetwork(draft, forTemplate),
  autostart: draft.autostart
})

export type DraftProblem =
  | 'diskImageMissing'
  | 'diskOrImageMissing'
  | 'poolMissing'
  | 'diskTooSmall'
  | 'memoryTooLow'
  | 'tooManyCpus'
  | 'tooMuchMemory'
  | 'templateExistingDisk'
  | 'fixedIpInvalid'
  | 'fixedIpOutside'
  | 'macInvalid'

/** What keeps the draft from becoming a machine, keyed by the part of the form that shows it. */
export const draftProblems = (
  draft: RecipeDraft,
  options: VirtualMachineCreationOptions,
  forTemplate: boolean
): Partial<Record<'disk' | 'hardware' | 'network', DraftProblem>> => {
  const problems: Partial<Record<'disk' | 'hardware' | 'network', DraftProblem>> = {}
  const preset = options.presets.find(item => item.id === draft.osPreset)
  const { disk } = draft
  if (disk.source === 'none' && !draft.cdrom) problems.disk = 'diskOrImageMissing'
  else if ((disk.source === 'clone' || disk.source === 'existing') && !disk.volume) problems.disk = 'diskImageMissing'
  else if (disk.source === 'existing' && forTemplate) problems.disk = 'templateExistingDisk'
  else if (disk.source === 'new' && !options.pools.some(pool => pool.uuid === disk.poolUuid))
    problems.disk = 'poolMissing'
  else if (disk.source === 'new' && preset && disk.sizeGib < 1) problems.disk = 'diskTooSmall'
  const maxVcpus = options.capabilities.maxVcpus ?? options.capabilities.cpuCount
  if (draft.vcpus > maxVcpus) problems.hardware = 'tooManyCpus'
  else if (draft.memoryMib > options.capabilities.memoryMib) problems.hardware = 'tooMuchMemory'
  else if (preset && draft.memoryMib < preset.minimum.memoryMib) problems.hardware = 'memoryTooLow'
  const choice = networkChoice(draft.network)
  if (!forTemplate && choice?.kind === 'network' && draft.fixedIp !== null) {
    const network = options.networks.find(candidate => candidate.name === choice.name)
    const ipProblem = fixedIpProblem(draft.fixedIp, network)
    if (ipProblem) problems.network = ipProblem
  }
  if (!forTemplate && !problems.network && draft.mac.trim() && !macPattern.test(draft.mac.trim()))
    problems.network = 'macInvalid'
  return problems
}
