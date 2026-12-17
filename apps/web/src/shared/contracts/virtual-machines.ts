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

export type VirtualMachineHost = OrchestratorApiSchemas['HostDto']
export type VirtualMachineHostPublicKey = OrchestratorApiSchemas['HostPublicKeyDto']
export type HostReadStatus = OrchestratorApiSchemas['HostReadStatusDto']

export type VirtualMachineNetworkList = OrchestratorApiSchemas['NetworkListDto']
export type VirtualMachineStoragePoolList = OrchestratorApiSchemas['StoragePoolListDto']
export type VirtualMachineVolumeList = OrchestratorApiSchemas['VolumeListDto']

export type VirtualMachineStreamToken = OrchestratorApiSchemas['VirtualMachineStreamTokenDto']
export type VirtualMachineStreamEvent = OrchestratorApiSchemas['VirtualMachineStreamEventDto']
export type VirtualMachineStreamMessage = OrchestratorApiSchemas['VirtualMachineStreamMessageDto']
export type ConsoleAutomation = OrchestratorApiSchemas['ConsoleAutomationDto']

/** What the BFF hands the browser to open the live stream: an absolute `wss://` URL and when its token stops working. */
export type VirtualMachineEventStream = { streamUrl: string; expiresAt: string }
