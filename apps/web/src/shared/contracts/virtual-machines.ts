import type { HostReadStatus } from '@rebroid/core/virtual-machines/common'
import type { ConsoleSession, ConsoleSettings, MachineConsoleInfo } from '@rebroid/core/virtual-machines/console'
import type { MachineDefinition, UpdateMachineDefinition } from '@rebroid/core/virtual-machines/definition'
import type { MachineDetail, MachineSummary } from '@rebroid/core/virtual-machines/machines'
import type { NetworkDhcpLeaseList, NetworkList } from '@rebroid/core/virtual-machines/networks'
import type {
  CreateMachine,
  MachineRecipe,
  RemovalPlan,
  SaveMachineTemplate
} from '@rebroid/core/virtual-machines/provisioning'
import type {
  MachineCompatibility,
  MachinePendingChanges,
  MachineStatsResponse,
  PulsesResponse
} from '@rebroid/core/virtual-machines/stats'
import type { MachineStorage, VolumeList } from '@rebroid/core/virtual-machines/storage'
import type { UpdateMachineTuning } from '@rebroid/core/virtual-machines/tuning'

export type { HostReadStatus } from '@rebroid/core/virtual-machines/common'

export type {
  ConsoleAutomation,
  /** What the orchestrator mints for a console: the session's path on the public host, with what it allows. */
  ConsoleSession as VirtualMachineConsoleSessionMint,
  ConsoleSettings as VirtualMachineConsoleSettings,
  ConsoleSetupResponse as VirtualMachineConsoleSetupResult,
  MachineConsoleInfo as VirtualMachineConsoleInfo,
  MachineScreenshot as VirtualMachineScreenshot
} from '@rebroid/core/virtual-machines/console'

export type {
  /** A machine's stored definition for the hardware editor: resources, devices and the revision to send back. */
  MachineDefinition as VirtualMachineDefinition,
  /** What an applied definition change returns: the definition read again, and when it takes effect. */
  MachineDefinitionUpdateResponse as VirtualMachineDefinitionUpdate,
  MachineHostDevice,
  UpdateMachineDefinition as VirtualMachineDefinitionChange
} from '@rebroid/core/virtual-machines/definition'

export type {
  /** A new host with what its admin does next: `enrolment` for an agent, `publicKey` for SSH. */
  CreatedHost as VirtualMachineCreatedHost,
  /** `address` is where an agent reaches this instance, but where Rebroid reaches an SSH host. */
  CreateHost as CreateVirtualMachineHostInput,
  Host as VirtualMachineHost,
  /** A `docker run` command and a Compose file that start a host's agent. */
  HostAgentCommand as VirtualMachineAgentCommand,
  /** The one command that starts a host's agent. It holds the enrolment token, so it is shown once and never stored. */
  HostEnrolment as VirtualMachineHostEnrolment,
  /** The key an SSH host must authorize, with the lines that do it. */
  HostPublicKey as VirtualMachineHostPublicKey,
  HostResources as VirtualMachineHostResources,
  UpdateHost as UpdateVirtualMachineHostInput
} from '@rebroid/core/virtual-machines/hosts'

export type {
  CreateMachineSnapshot as VirtualMachineSnapshotInput,
  /** What a lifecycle action or an autostart change returns: the machine read again, with its host's freshness. */
  MachineActionResponse as VirtualMachineActionResponse,
  MachineList as VirtualMachineList,
  MachineSnapshot as VirtualMachineSnapshot,
  MachineSummary as VirtualMachineSummary,
  MachineXmlResponse as VirtualMachineXml
} from '@rebroid/core/virtual-machines/machines'

export type {
  MachineAnnotation as VirtualMachineAnnotation,
  UpdateMachineMetadata as VirtualMachineMetadataInput
} from '@rebroid/core/virtual-machines/metadata'

export type {
  /** The settings of a network to define, as the orchestrator takes them. */
  CreateNetwork as CreateVirtualMachineNetworkInput,
  /** A created network read again; `incomplete` names the steps after defining that failed (start, autostart). */
  CreateNetworkResponse as VirtualMachineNetworkCreateResponse,
  /** What a network action returns: the network read again, with its host's freshness. */
  NetworkActionResponse as VirtualMachineNetworkActionResponse,
  /** A network's stored definition: XML, revision, structured settings and whether the running network differs. */
  NetworkConfig as VirtualMachineNetworkConfig,
  /** A stored change: the definition read again and whether the running network took it. */
  NetworkConfigUpdateResponse as VirtualMachineNetworkConfigUpdate,
  NetworkList as VirtualMachineNetworkList,
  /** What the network editor writes. */
  NetworkSettings as VirtualMachineNetworkSettings,
  NetworkXmlResponse as VirtualMachineNetworkXml,
  UpdateNetworkConfig as VirtualMachineNetworkConfigChange
} from '@rebroid/core/virtual-machines/networks'

export type {
  CreateMachineFromTemplate as VirtualMachineCreateFromTemplateInput,
  /** A created machine read again; `incomplete` names the steps after creating it that failed (autostart). */
  CreateMachineResponse as VirtualMachineCreateResponse,
  /** What a host offers a new machine: its limits, the presets, running pools with their volumes, and networks. */
  CreationOptions as VirtualMachineCreationOptions,
  DeleteMachine as VirtualMachineDeleteInput,
  DeleteMachineResponse as VirtualMachineDeleteResult,
  /** What a new machine is made of: its system preset, hardware, disk, installation image and network. */
  MachineRecipe as VirtualMachineRecipe,
  MachineTemplate as VirtualMachineTemplate,
  MachineTemplateList as VirtualMachineTemplateList,
  MachineXmlPreview as VirtualMachineXmlPreview,
  OsPreset as VirtualMachineOsPreset
} from '@rebroid/core/virtual-machines/provisioning'

export type {
  /** What the host supports for the machine, with the machine's own settings checked against it. */
  MachineCompatibility as VirtualMachineCompatibility,
  /** What the guest agent reports, read on demand. */
  MachineGuestInfo as VirtualMachineGuestInfo,
  /** Disk capacity and errors, guest memory and hypervisor messages. */
  MachineHealth as VirtualMachineHealth,
  /** What a running machine gets at its next start; empty for a machine that is off. */
  MachinePendingChanges as VirtualMachinePendingChanges,
  /** One sample of a machine's cumulative libvirt counters; `stats` is null while the machine is not running. */
  MachineStatsResponse as VirtualMachineStatsRead,
  PulsesRequest as VirtualMachinePulsesRequest,
  PulsesResponse as VirtualMachinePulses
} from '@rebroid/core/virtual-machines/stats'

export type {
  BeginBackup as VirtualMachineBackupRequest,
  CreateCheckpoint as VirtualMachineCheckpointRequest,
  /** What defining a pool takes. Only directory pools exist so far. */
  CreateStoragePool as CreateStoragePoolInput,
  MachineCheckpoint as VirtualMachineCheckpoint,
  /** A machine's disks with backing chains and block jobs, checkpoints and the running job. Administrators only. */
  MachineStorage as VirtualMachineStorage,
  StartBlockJob as VirtualMachineBlockJobRequest,
  /** What activating, deactivating or changing the autostart of a pool returns: the pool read again. */
  StoragePoolActionResponse as VirtualMachineStoragePoolActionResponse,
  StoragePoolList as VirtualMachineStoragePoolList,
  VolumeList as VirtualMachineVolumeList
} from '@rebroid/core/virtual-machines/storage'

export type { MachineStreamEvent as VirtualMachineStreamEvent } from '@rebroid/core/virtual-machines/stream'

export type {
  /** Everything that can be tuned on a machine: `live` as it runs, `config` as it starts next. Administrators only. */
  MachineTuning as VirtualMachineTuning,
  MachineTuningUpdateResponse as VirtualMachineTuningUpdate,
  /** Tuning changes applied together in one scope. */
  UpdateMachineTuning as VirtualMachineTuningChange
} from '@rebroid/core/virtual-machines/tuning'

/** What the actions on a machine need to know of it, wherever its menu opens. */
export type VirtualMachineActionTarget = { machine: MachineSummary; host: HostReadStatus | undefined }

/** The hardware a machine lists: only for accounts that may view backend details. */
type VirtualMachineHardware = Pick<MachineDetail, 'disks' | 'interfaces' | 'graphics'>
type VirtualMachineDetail = Omit<MachineDetail, keyof VirtualMachineHardware> & Partial<VirtualMachineHardware>

/** What the machine page reads: the machine, its host's freshness and its console setup. */
export type VirtualMachineDetailRead = {
  host: HostReadStatus
  machine: VirtualMachineDetail
  console: MachineConsoleInfo
}
export type VirtualMachineStatsSample = NonNullable<MachineStatsResponse['stats']>
export type VirtualMachinePulse = Omit<PulsesResponse['hosts'][number], 'hostId'>
/** @public */
export type VirtualMachineDefinitionDevice = MachineDefinition['devices'][number]
/** @public */
export type VirtualMachineDefinitionOperation = UpdateMachineDefinition['devices'][number]
/**
 * Why a part of a definition change was refused.
 * @public
 */
export type VirtualMachineDefinitionErrorCode =
  | 'required'
  | 'invalid'
  | 'duplicate'
  | 'immutable'
  | 'unsupported'
  | 'not_found'
  | 'limit'
  | 'xml_invalid'
  | 'kind_changed'
  | 'id_changed'
  | 'rejected'

export type VirtualMachinePendingChange = MachinePendingChanges['changes'][number]
export type VirtualMachineSupportStatus = MachineCompatibility['checks'][number]['status']

export type VirtualMachineTuningScope = UpdateMachineTuning['scope']
export type VirtualMachineStorageDisk = MachineStorage['disks'][number]

export type VirtualMachineNetwork = NetworkList['networks'][number]
/** The power actions of a network. A restart starts the stored definition, so pending changes take effect. */
export type VirtualMachineNetworkAction = 'start' | 'stop' | 'restart'
export type VirtualMachineNetworkDhcpLease = NetworkDhcpLeaseList['leases'][number]
export type VirtualMachineStoragePoolAction = 'activate' | 'deactivate'
export type VirtualMachineVolume = VolumeList['volumes'][number]

export type VirtualMachineKeyboardLayout = ConsoleSettings['keyboardLayout']

/** The lifecycle actions the orchestrator's action route takes. */
export type VirtualMachineLifecycleAction = 'start' | 'shutdown' | 'force-off' | 'reboot' | 'reset' | 'pause' | 'resume'

/**
 * What the BFF hands the browser to open a console: an absolute `wss://` URL that carries the session id, and what the
 * session allows. Each one opens once, within 60 seconds.
 */
export type VirtualMachineConsoleSession = {
  protocol: ConsoleSession['protocol']
  url: string
  expiresAt: string
  capabilities: ConsoleSession['capabilities']
  clipboard: ConsoleSession['clipboard']
  pointer: ConsoleSession['pointer']
  /** For RDP, which the browser signs in to: the sign-in that the account saved for this machine. */
  signIn: ConsoleSession['signIn']
}

/** A machine of the account itself, to which it may link a connection. */
export type ConnectableMachine = { hostId: string; hostName: string; uuid: string; name: string }

/** Volume image uploads go through the edge straight to the orchestrator, like backup uploads. */
export const volumeUploadUrl = (hostId: string, poolUuid: string, name: string) =>
  `/virtual-machines/transfer/volumes?${new URLSearchParams({ host: hostId, pool: poolUuid, name }).toString()}`

export type VirtualMachineOsPresetId = MachineRecipe['osPreset']
export type VirtualMachineCreateInput = CreateMachine & { recipe: MachineRecipe }
export type VirtualMachineTemplateInput = SaveMachineTemplate & { recipe: MachineRecipe }
/** A machine's disks, the volumes behind them, and which of those the caller may delete with it. */
export type VirtualMachineRemovalPlan = { disks: VirtualMachineRemovalDisk[] }
type RemovalPlanDisk = RemovalPlan['disks'][number]
/** The browser never gets the path of a volume. */
export type VirtualMachineRemovalDisk = Omit<RemovalPlanDisk, 'volume'> & {
  volume: Omit<NonNullable<RemovalPlanDisk['volume']>, 'path'> | null
}
