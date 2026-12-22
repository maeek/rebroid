import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type VirtualMachineSummary = OrchestratorApiSchemas['MachineSummaryDto']
export type VirtualMachineList = OrchestratorApiSchemas['MachineListDto']

/** The hardware a machine lists: only for accounts that may view backend details. */
type VirtualMachineHardware = Pick<OrchestratorApiSchemas['MachineDetailDto'], 'disks' | 'interfaces' | 'graphics'>
type VirtualMachineDetail = Omit<OrchestratorApiSchemas['MachineDetailDto'], keyof VirtualMachineHardware> &
  Partial<VirtualMachineHardware>
export type VirtualMachineConsoleInfo = OrchestratorApiSchemas['MachineConsoleInfoDto']

/** What the machine page reads: the machine, its host's freshness and its console setup. */
export type VirtualMachineDetailRead = {
  host: HostReadStatus
  machine: VirtualMachineDetail
  console: VirtualMachineConsoleInfo
}
export type VirtualMachineXml = OrchestratorApiSchemas['MachineXmlResponseDto']
/** One sample of a machine's cumulative libvirt counters; `stats` is null while the machine is not running. */
export type VirtualMachineStatsRead = OrchestratorApiSchemas['MachineStatsResponseDto']
export type VirtualMachineStatsSample = NonNullable<VirtualMachineStatsRead['stats']>
export type VirtualMachinePulses = OrchestratorApiSchemas['PulsesResponseDto']
export type VirtualMachinePulse = Omit<OrchestratorApiSchemas['HostPulseDto'], 'hostId'>
export type VirtualMachinePulsesRequest = OrchestratorApiSchemas['PulsesRequestDto']
/** A machine's stored definition for the hardware editor: resources, devices and the revision to send back. */
export type VirtualMachineDefinition = OrchestratorApiSchemas['MachineDefinitionDto']
/** @public */
export type VirtualMachineDefinitionDevice = OrchestratorApiSchemas['MachineDefinitionDeviceDto']
/** What an applied definition change returns: the definition read again, and when it takes effect. */
export type VirtualMachineDefinitionUpdate = OrchestratorApiSchemas['MachineDefinitionUpdateResponseDto']
export type VirtualMachineDefinitionChange = OrchestratorApiSchemas['UpdateMachineDefinitionDto']
/** @public */
export type VirtualMachineDefinitionOperation = OrchestratorApiSchemas['MachineDeviceOperationDto']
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
export type VirtualMachinePendingChanges = OrchestratorApiSchemas['MachinePendingChangesDto']
export type VirtualMachinePendingChange = VirtualMachinePendingChanges['changes'][number]
/** What the host supports for the machine, with the machine's own settings checked against it. */
export type VirtualMachineCompatibility = OrchestratorApiSchemas['MachineCompatibilityDto']
export type VirtualMachineSupportStatus = VirtualMachineCompatibility['checks'][number]['status']
/** Disk capacity and errors, guest memory and hypervisor messages. */
export type VirtualMachineHealth = OrchestratorApiSchemas['MachineHealthDto']
/** What the guest agent reports, read on demand. */
export type VirtualMachineGuestInfo = OrchestratorApiSchemas['MachineGuestInfoDto']

export type VirtualMachineSnapshot = OrchestratorApiSchemas['MachineSnapshotDto']
/** Everything that can be tuned on a machine: `live` as it runs, `config` as it starts next. Administrators only. */
export type VirtualMachineTuning = OrchestratorApiSchemas['MachineTuningDto']
/** Tuning changes applied together in one scope. */
export type VirtualMachineTuningChange = OrchestratorApiSchemas['UpdateMachineTuningDto']
export type VirtualMachineTuningScope = VirtualMachineTuningChange['scope']
export type VirtualMachineTuningUpdate = OrchestratorApiSchemas['MachineTuningUpdateResponseDto']
/** A machine's disks with backing chains and block jobs, checkpoints and the running job. Administrators only. */
export type VirtualMachineStorage = OrchestratorApiSchemas['MachineStorageDto']
export type VirtualMachineStorageDisk = VirtualMachineStorage['disks'][number]
export type VirtualMachineCheckpoint = OrchestratorApiSchemas['MachineCheckpointDto']
export type VirtualMachineBlockJobRequest = OrchestratorApiSchemas['StartBlockJobDto']
export type VirtualMachineCheckpointRequest = OrchestratorApiSchemas['CreateCheckpointDto']
export type VirtualMachineBackupRequest = OrchestratorApiSchemas['BeginBackupDto']
export type VirtualMachineSnapshotInput = OrchestratorApiSchemas['CreateMachineSnapshotDto']

export type VirtualMachineHost = OrchestratorApiSchemas['HostDto']
export type VirtualMachineHostResources = OrchestratorApiSchemas['HostResourcesDto']
export type HostReadStatus = OrchestratorApiSchemas['HostReadStatusDto']
/** A `docker run` command and a Compose file that start a host's agent. */
export type VirtualMachineAgentCommand = OrchestratorApiSchemas['HostAgentCommandDto']
/** The one command that starts a host's agent. It holds the enrolment token, so it is shown once and never stored. */
export type VirtualMachineHostEnrolment = OrchestratorApiSchemas['HostEnrolmentDto']
/** The key an SSH host must authorize, with the lines that do it. */
export type VirtualMachineHostPublicKey = OrchestratorApiSchemas['HostPublicKeyDto']
/** A new host with what its admin does next: `enrolment` for an agent, `publicKey` for SSH. */
export type VirtualMachineCreatedHost = OrchestratorApiSchemas['CreatedHostDto']
/** `address` is where an agent reaches this instance, but where Rebroid reaches an SSH host. */
export type CreateVirtualMachineHostInput =
  OrchestratorApiSchemas['CreateAgentHostDto'] | OrchestratorApiSchemas['CreateSshHostDto']
export type UpdateVirtualMachineHostInput = OrchestratorApiSchemas['UpdateHostDto']

export type VirtualMachineNetworkList = OrchestratorApiSchemas['NetworkListDto']
export type VirtualMachineNetwork = VirtualMachineNetworkList['networks'][number]
/** What a network action returns: the network read again, with its host's freshness. */
export type VirtualMachineNetworkActionResponse = OrchestratorApiSchemas['NetworkActionResponseDto']
export type VirtualMachineNetworkXml = OrchestratorApiSchemas['NetworkXmlResponseDto']
/** The settings of a network to define, as the orchestrator takes them. */
export type CreateVirtualMachineNetworkInput = OrchestratorApiSchemas['CreateNetworkDto']
/** A created network read again; `incomplete` names the steps after defining that failed (start, autostart). */
export type VirtualMachineNetworkCreateResponse = OrchestratorApiSchemas['CreateNetworkResponseDto']
/** The power actions of a network. A restart starts the stored definition, so pending changes take effect. */
export type VirtualMachineNetworkAction = 'start' | 'stop' | 'restart'
/** A network's stored definition: XML, revision, structured settings and whether the running network differs. */
export type VirtualMachineNetworkConfig = OrchestratorApiSchemas['NetworkConfigDto']
/** What the network editor writes. */
export type VirtualMachineNetworkSettings = OrchestratorApiSchemas['NetworkSettingsDto']
export type VirtualMachineNetworkConfigChange = OrchestratorApiSchemas['UpdateNetworkConfigDto']
/** A stored change: the definition read again and whether the running network took it. */
export type VirtualMachineNetworkConfigUpdate = OrchestratorApiSchemas['NetworkConfigUpdateResponseDto']
export type VirtualMachineNetworkDhcpLease = OrchestratorApiSchemas['NetworkDhcpLeaseDto']
export type VirtualMachineStoragePoolList = OrchestratorApiSchemas['StoragePoolListDto']
/** What activating, deactivating or changing the autostart of a pool returns: the pool read again. */
export type VirtualMachineStoragePoolActionResponse = OrchestratorApiSchemas['StoragePoolActionResponseDto']
/** What defining a pool takes. Only directory pools exist so far. */
export type CreateStoragePoolInput = OrchestratorApiSchemas['CreateStoragePoolDto']
export type VirtualMachineStoragePoolAction = 'activate' | 'deactivate'
export type VirtualMachineVolumeList = OrchestratorApiSchemas['VolumeListDto']
export type VirtualMachineVolume = VirtualMachineVolumeList['volumes'][number]

/** What a lifecycle action or an autostart change returns: the machine read again, with its host's freshness. */
export type VirtualMachineActionResponse = OrchestratorApiSchemas['MachineActionResponseDto']
/** A created machine read again; `incomplete` names the steps after creating it that failed (autostart). */
export type VirtualMachineCreateResponse = OrchestratorApiSchemas['CreateMachineResponseDto']
export type VirtualMachineAnnotation = OrchestratorApiSchemas['MachineAnnotationDto']
export type VirtualMachineConsoleSetupResult = OrchestratorApiSchemas['ConsoleSetupResponseDto']
export type VirtualMachineConsoleSettings = OrchestratorApiSchemas['ConsoleSettingsDto']
export type VirtualMachineKeyboardLayout = VirtualMachineConsoleSettings['keyboardLayout']
export type VirtualMachineMetadataInput = OrchestratorApiSchemas['UpdateMachineMetadataDto']

/** The lifecycle actions the orchestrator's action route takes. */
export type VirtualMachineLifecycleAction = 'start' | 'shutdown' | 'force-off' | 'reboot' | 'reset' | 'pause' | 'resume'

export type VirtualMachineStreamToken = OrchestratorApiSchemas['VirtualMachineStreamTokenDto']
export type VirtualMachineStreamEvent = OrchestratorApiSchemas['VirtualMachineStreamEventDto']
export type VirtualMachineStreamMessage = OrchestratorApiSchemas['VirtualMachineStreamMessageDto']
export type ConsoleAutomation = OrchestratorApiSchemas['ConsoleAutomationDto']

/**
 * What the BFF hands the browser for the live stream: an absolute `wss://` URL that opens it, and the token in that
 * URL, which renews an open one instead. Either use spends the token.
 */
export type VirtualMachineEventStream = { streamUrl: string; token: string }

/** What the orchestrator mints for a console: the session's path on the public host, with what it allows. */
export type VirtualMachineConsoleSessionMint = OrchestratorApiSchemas['ConsoleSessionDto']

/**
 * What the BFF hands the browser to open a console: an absolute `wss://` URL that carries the session id, and what the
 * session allows. Each one opens once, within 60 seconds.
 */
export type VirtualMachineConsoleSession = {
  url: string
  expiresAt: string
  capabilities: VirtualMachineConsoleSessionMint['capabilities']
  clipboard: VirtualMachineConsoleSessionMint['clipboard']
  pointer: VirtualMachineConsoleSessionMint['pointer']
}

/** Volume image uploads go through the edge straight to the orchestrator, like backup uploads. */
export const volumeUploadUrl = (hostId: string, poolUuid: string, name: string) =>
  `/virtual-machines/transfer/volumes?${new URLSearchParams({ host: hostId, pool: poolUuid, name }).toString()}`

export type MachineHostDevice = OrchestratorApiSchemas['MachineHostDeviceDto']

/** What a new machine is made of: its system preset, hardware, disk, installation image and network. */
export type VirtualMachineRecipe = OrchestratorApiSchemas['MachineRecipeDto']
export type VirtualMachineOsPresetId = VirtualMachineRecipe['osPreset']
export type VirtualMachineOsPreset = OrchestratorApiSchemas['OsPresetDto']
/** What a host offers a new machine: its limits, the presets, running pools with their volumes, and networks. */
export type VirtualMachineCreationOptions = OrchestratorApiSchemas['CreationOptionsDto']
export type VirtualMachineCreateInput = OrchestratorApiSchemas['CreateMachineDto']
export type VirtualMachineCreateFromTemplateInput = OrchestratorApiSchemas['CreateMachineFromTemplateDto']
export type VirtualMachineXmlPreview = OrchestratorApiSchemas['MachineXmlPreviewDto']
export type VirtualMachineTemplate = OrchestratorApiSchemas['MachineTemplateDto']
export type VirtualMachineTemplateList = OrchestratorApiSchemas['MachineTemplateListDto']
export type VirtualMachineTemplateInput = OrchestratorApiSchemas['SaveMachineTemplateDto']
/** A machine's disks, the volumes behind them, and which of those the caller may delete with it. */
export type VirtualMachineRemovalPlan = OrchestratorApiSchemas['RemovalPlanDto']
export type VirtualMachineRemovalDisk = VirtualMachineRemovalPlan['disks'][number]
export type VirtualMachineDeleteInput = OrchestratorApiSchemas['DeleteMachineDto']
export type VirtualMachineDeleteResult = OrchestratorApiSchemas['DeleteMachineResponseDto']
