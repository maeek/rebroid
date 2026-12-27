import type { HostReadStatus } from '@rebroid/core/virtual-machines/common'
import type {
  ConsoleAutomation,
  ConsoleSession,
  ConsoleSettings,
  ConsoleSetupResponse,
  MachineConsoleInfo,
  MachineScreenshot
} from '@rebroid/core/virtual-machines/console'
import type {
  MachineDefinition,
  MachineDefinitionUpdateResponse,
  MachineHostDevice,
  UpdateMachineDefinition
} from '@rebroid/core/virtual-machines/definition'
import type {
  CreatedHost,
  CreateHost,
  Host,
  HostAgentCommand,
  HostEnrolment,
  HostPublicKey,
  HostResources,
  UpdateHost
} from '@rebroid/core/virtual-machines/hosts'
import type {
  CreateMachineSnapshot,
  MachineActionResponse,
  MachineDetail,
  MachineList,
  MachineSnapshot,
  MachineSummary,
  MachineXmlResponse
} from '@rebroid/core/virtual-machines/machines'
import type { MachineAnnotation, UpdateMachineMetadata } from '@rebroid/core/virtual-machines/metadata'
import type {
  CreateNetwork,
  CreateNetworkResponse,
  NetworkActionResponse,
  NetworkConfig,
  NetworkConfigUpdateResponse,
  NetworkDhcpLeaseList,
  NetworkList,
  NetworkSettings,
  NetworkXmlResponse,
  UpdateNetworkConfig
} from '@rebroid/core/virtual-machines/networks'
import type {
  CreateMachine,
  CreateMachineFromTemplate,
  CreateMachineResponse,
  CreationOptions,
  DeleteMachine,
  DeleteMachineResponse,
  MachineRecipe,
  MachineTemplate,
  MachineTemplateList,
  MachineXmlPreview,
  OsPreset,
  RemovalPlan,
  SaveMachineTemplate
} from '@rebroid/core/virtual-machines/provisioning'
import type {
  MachineCompatibility,
  MachineGuestInfo,
  MachineHealth,
  MachinePendingChanges,
  MachineStatsResponse,
  PulsesRequest,
  PulsesResponse
} from '@rebroid/core/virtual-machines/stats'
import type {
  BeginBackup,
  CreateCheckpoint,
  CreateStoragePool,
  MachineCheckpoint,
  MachineStorage,
  StartBlockJob,
  StoragePoolActionResponse,
  StoragePoolList,
  VolumeList
} from '@rebroid/core/virtual-machines/storage'
import type { MachineStreamEvent } from '@rebroid/core/virtual-machines/stream'
import type {
  MachineTuning,
  MachineTuningUpdateResponse,
  UpdateMachineTuning
} from '@rebroid/core/virtual-machines/tuning'

export type VirtualMachineSummary = MachineSummary
export type VirtualMachineList = MachineList
/** What the actions on a machine need to know of it, wherever its menu opens. */
export type VirtualMachineActionTarget = { machine: VirtualMachineSummary; host: HostReadStatus | undefined }

/** The hardware a machine lists: only for accounts that may view backend details. */
type VirtualMachineHardware = Pick<MachineDetail, 'disks' | 'interfaces' | 'graphics'>
type VirtualMachineDetail = Omit<MachineDetail, keyof VirtualMachineHardware> & Partial<VirtualMachineHardware>
export type VirtualMachineConsoleInfo = MachineConsoleInfo
export type VirtualMachineScreenshot = MachineScreenshot

/** What the machine page reads: the machine, its host's freshness and its console setup. */
export type VirtualMachineDetailRead = {
  host: HostReadStatus
  machine: VirtualMachineDetail
  console: VirtualMachineConsoleInfo
}
export type VirtualMachineXml = MachineXmlResponse
/** One sample of a machine's cumulative libvirt counters; `stats` is null while the machine is not running. */
export type VirtualMachineStatsRead = MachineStatsResponse
export type VirtualMachineStatsSample = NonNullable<VirtualMachineStatsRead['stats']>
export type VirtualMachinePulses = PulsesResponse
export type VirtualMachinePulse = Omit<VirtualMachinePulses['hosts'][number], 'hostId'>
export type VirtualMachinePulsesRequest = PulsesRequest
/** A machine's stored definition for the hardware editor: resources, devices and the revision to send back. */
export type VirtualMachineDefinition = MachineDefinition
/** @public */
export type VirtualMachineDefinitionDevice = VirtualMachineDefinition['devices'][number]
/** What an applied definition change returns: the definition read again, and when it takes effect. */
export type VirtualMachineDefinitionUpdate = MachineDefinitionUpdateResponse
export type VirtualMachineDefinitionChange = UpdateMachineDefinition
/** @public */
export type VirtualMachineDefinitionOperation = VirtualMachineDefinitionChange['devices'][number]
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

/** What a running machine gets at its next start; empty for a machine that is off. */
export type VirtualMachinePendingChanges = MachinePendingChanges
export type VirtualMachinePendingChange = VirtualMachinePendingChanges['changes'][number]
/** What the host supports for the machine, with the machine's own settings checked against it. */
export type VirtualMachineCompatibility = MachineCompatibility
export type VirtualMachineSupportStatus = VirtualMachineCompatibility['checks'][number]['status']
/** Disk capacity and errors, guest memory and hypervisor messages. */
export type VirtualMachineHealth = MachineHealth
/** What the guest agent reports, read on demand. */
export type VirtualMachineGuestInfo = MachineGuestInfo

export type VirtualMachineSnapshot = MachineSnapshot
/** Everything that can be tuned on a machine: `live` as it runs, `config` as it starts next. Administrators only. */
export type VirtualMachineTuning = MachineTuning
/** Tuning changes applied together in one scope. */
export type VirtualMachineTuningChange = UpdateMachineTuning
export type VirtualMachineTuningScope = VirtualMachineTuningChange['scope']
export type VirtualMachineTuningUpdate = MachineTuningUpdateResponse
/** A machine's disks with backing chains and block jobs, checkpoints and the running job. Administrators only. */
export type VirtualMachineStorage = MachineStorage
export type VirtualMachineStorageDisk = VirtualMachineStorage['disks'][number]
export type VirtualMachineCheckpoint = MachineCheckpoint
export type VirtualMachineBlockJobRequest = StartBlockJob
export type VirtualMachineCheckpointRequest = CreateCheckpoint
export type VirtualMachineBackupRequest = BeginBackup
export type VirtualMachineSnapshotInput = CreateMachineSnapshot

export type { HostReadStatus }
export type VirtualMachineHost = Host
export type VirtualMachineHostResources = HostResources
/** A `docker run` command and a Compose file that start a host's agent. */
export type VirtualMachineAgentCommand = HostAgentCommand
/** The one command that starts a host's agent. It holds the enrolment token, so it is shown once and never stored. */
export type VirtualMachineHostEnrolment = HostEnrolment
/** The key an SSH host must authorize, with the lines that do it. */
export type VirtualMachineHostPublicKey = HostPublicKey
/** A new host with what its admin does next: `enrolment` for an agent, `publicKey` for SSH. */
export type VirtualMachineCreatedHost = CreatedHost
/** `address` is where an agent reaches this instance, but where Rebroid reaches an SSH host. */
export type CreateVirtualMachineHostInput = CreateHost
export type UpdateVirtualMachineHostInput = UpdateHost

export type VirtualMachineNetworkList = NetworkList
export type VirtualMachineNetwork = VirtualMachineNetworkList['networks'][number]
/** What a network action returns: the network read again, with its host's freshness. */
export type VirtualMachineNetworkActionResponse = NetworkActionResponse
export type VirtualMachineNetworkXml = NetworkXmlResponse
/** The settings of a network to define, as the orchestrator takes them. */
export type CreateVirtualMachineNetworkInput = CreateNetwork
/** A created network read again; `incomplete` names the steps after defining that failed (start, autostart). */
export type VirtualMachineNetworkCreateResponse = CreateNetworkResponse
/** The power actions of a network. A restart starts the stored definition, so pending changes take effect. */
export type VirtualMachineNetworkAction = 'start' | 'stop' | 'restart'
/** A network's stored definition: XML, revision, structured settings and whether the running network differs. */
export type VirtualMachineNetworkConfig = NetworkConfig
/** What the network editor writes. */
export type VirtualMachineNetworkSettings = NetworkSettings
export type VirtualMachineNetworkConfigChange = UpdateNetworkConfig
/** A stored change: the definition read again and whether the running network took it. */
export type VirtualMachineNetworkConfigUpdate = NetworkConfigUpdateResponse
export type VirtualMachineNetworkDhcpLease = NetworkDhcpLeaseList['leases'][number]
export type VirtualMachineStoragePoolList = StoragePoolList
/** What activating, deactivating or changing the autostart of a pool returns: the pool read again. */
export type VirtualMachineStoragePoolActionResponse = StoragePoolActionResponse
/** What defining a pool takes. Only directory pools exist so far. */
export type CreateStoragePoolInput = CreateStoragePool
export type VirtualMachineStoragePoolAction = 'activate' | 'deactivate'
export type VirtualMachineVolumeList = VolumeList
export type VirtualMachineVolume = VirtualMachineVolumeList['volumes'][number]

/** What a lifecycle action or an autostart change returns: the machine read again, with its host's freshness. */
export type VirtualMachineActionResponse = MachineActionResponse
/** A created machine read again; `incomplete` names the steps after creating it that failed (autostart). */
export type VirtualMachineCreateResponse = CreateMachineResponse
export type VirtualMachineAnnotation = MachineAnnotation
export type VirtualMachineConsoleSetupResult = ConsoleSetupResponse
export type VirtualMachineConsoleSettings = ConsoleSettings
export type VirtualMachineKeyboardLayout = VirtualMachineConsoleSettings['keyboardLayout']
export type VirtualMachineMetadataInput = UpdateMachineMetadata

/** The lifecycle actions the orchestrator's action route takes. */
export type VirtualMachineLifecycleAction = 'start' | 'shutdown' | 'force-off' | 'reboot' | 'reset' | 'pause' | 'resume'

export type VirtualMachineStreamEvent = MachineStreamEvent
export type { ConsoleAutomation }

/** What the orchestrator mints for a console: the session's path on the public host, with what it allows. */
export type VirtualMachineConsoleSessionMint = ConsoleSession

/**
 * What the BFF hands the browser to open a console: an absolute `wss://` URL that carries the session id, and what the
 * session allows. Each one opens once, within 60 seconds.
 */
export type VirtualMachineConsoleSession = {
  protocol: VirtualMachineConsoleSessionMint['protocol']
  url: string
  expiresAt: string
  capabilities: VirtualMachineConsoleSessionMint['capabilities']
  clipboard: VirtualMachineConsoleSessionMint['clipboard']
  pointer: VirtualMachineConsoleSessionMint['pointer']
  /** For RDP, which the browser signs in to: the sign-in that the account saved for this machine. */
  signIn: VirtualMachineConsoleSessionMint['signIn']
}

/** A machine of the account itself, to which it may link a connection. */
export type ConnectableMachine = { hostId: string; hostName: string; uuid: string; name: string }

/** Volume image uploads go through the edge straight to the orchestrator, like backup uploads. */
export const volumeUploadUrl = (hostId: string, poolUuid: string, name: string) =>
  `/virtual-machines/transfer/volumes?${new URLSearchParams({ host: hostId, pool: poolUuid, name }).toString()}`

export type { MachineHostDevice }

/** What a new machine is made of: its system preset, hardware, disk, installation image and network. */
export type VirtualMachineRecipe = MachineRecipe
export type VirtualMachineOsPresetId = VirtualMachineRecipe['osPreset']
export type VirtualMachineOsPreset = OsPreset
/** What a host offers a new machine: its limits, the presets, running pools with their volumes, and networks. */
export type VirtualMachineCreationOptions = CreationOptions
export type VirtualMachineCreateInput = CreateMachine & { recipe: VirtualMachineRecipe }
export type VirtualMachineCreateFromTemplateInput = CreateMachineFromTemplate
export type VirtualMachineXmlPreview = MachineXmlPreview
export type VirtualMachineTemplate = MachineTemplate
export type VirtualMachineTemplateList = MachineTemplateList
export type VirtualMachineTemplateInput = SaveMachineTemplate & { recipe: VirtualMachineRecipe }
/** A machine's disks, the volumes behind them, and which of those the caller may delete with it. */
export type VirtualMachineRemovalPlan = { disks: VirtualMachineRemovalDisk[] }
type RemovalPlanDisk = RemovalPlan['disks'][number]
/** The browser never gets the path of a volume. */
export type VirtualMachineRemovalDisk = Omit<RemovalPlanDisk, 'volume'> & {
  volume: Omit<NonNullable<RemovalPlanDisk['volume']>, 'path'> | null
}
export type VirtualMachineDeleteInput = DeleteMachine
export type VirtualMachineDeleteResult = DeleteMachineResponse
