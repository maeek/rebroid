import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import type { RuntimeImageKind } from '@rebroid/core/android/redroid-runtime'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type AndroidApplication = Omit<OrchestratorApiSchemas['AndroidApplicationResponseDto'], 'runtime'> & {
  ownerDisplayName?: string | null
  runtime: OrchestratorApiSchemas['AndroidApplicationResponseDto']['runtime'] & {
    kind?: RuntimeImageKind
  }
}

export type FirewallPolicyApplication = Pick<AndroidApplication, 'id' | 'name' | 'ownerUserId'> & {
  ownerUsername?: string
  status: Pick<AndroidApplication['status'], 'currentStatus'>
  network: Pick<AndroidApplication['network'], 'policy'>
}

export type ApplicationCommandResult = OrchestratorApiSchemas['ApplicationCommandResultDto']
export type ApplicationPowerAcknowledgement = Pick<
  ApplicationCommandResult,
  'status' | 'lifecycleStage' | 'message' | 'profile'
>
export type ApplicationName = Pick<AndroidApplication, 'id' | 'name'>
export type AndroidApplicationSummary = OrchestratorApiSchemas['AndroidApplicationSummaryResponseDto']
export type AndroidApplicationDetailState = OrchestratorApiSchemas['AndroidApplicationDetailStateDto']
export type ApplicationDetailRefresh = {
  app: AndroidApplication | null
  state: AndroidApplicationDetailState | null
}

export type AndroidApplicationStatus = AndroidApplication['status']['currentStatus']
export type AndroidApplicationLifecycleStage = AndroidApplication['status']['lifecycleStage']
export type AndroidApplicationStatusDetail = NonNullable<AndroidApplication['status']['detail']>
export type AndroidApplicationFailure = NonNullable<AndroidApplication['errors']['failure']>
export type ApplicationFailureCode = AndroidApplicationFailure['code']
export type ApplicationFailureOperation = AndroidApplicationFailure['operation']
export type AndroidImagePullProgress = NonNullable<AndroidApplication['status']['progress']>
export type AndroidNetworkPolicyResult = NonNullable<AndroidApplication['network']['policy']['result']>
/** The egress gateway a device reaches the internet through, with its state. Null is Direct. */
export type AndroidEgressRoute = OrchestratorApiSchemas['AndroidEgressRoute']
export type DeviceEgressRouteResult = OrchestratorApiSchemas['DeviceEgressRouteDto']
export type ApplicationProfileMode = AndroidApplication['storage']['profileMode']
export type ScrcpyTransport = AndroidApplication['runtime']['scrcpyTransport']
export type UploadedApk = OrchestratorApiSchemas['UploadedApkResponseDto']
export type ApplicationLog = OrchestratorApiSchemas['ApplicationLogDto']
export type ApplicationRuntimeFile = OrchestratorApiSchemas['ApplicationRuntimeFileDto']
export type ApplicationRuntimeFileUpload = OrchestratorApiSchemas['ApplicationRuntimeFileUploadDto']
export type ApplicationRuntimeFileDownload = OrchestratorApiSchemas['ApplicationRuntimeFileDownloadDto']
export type CreateApplicationRuntimeDirectoryInput = OrchestratorApiSchemas['CreateApplicationRuntimeDirectoryDto']
export type RenameApplicationRuntimeFileInput = OrchestratorApiSchemas['RenameApplicationRuntimeFileDto']
export type DeleteApplicationRuntimeFileResult = OrchestratorApiSchemas['DeleteApplicationRuntimeFileDto']
export type ApplicationScreenshot = OrchestratorApiSchemas['ApplicationScreenshotDto']
export type ApplicationRuntimeSnapshot = OrchestratorApiSchemas['ApplicationRuntimeSnapshotDto']
export type ApplicationViewerControlCommand = OrchestratorApiSchemas['ApplicationViewerControlDto']['command']
export type ApplicationViewerControlResponse = OrchestratorApiSchemas['ApplicationViewerControlResponseDto']
export type ScrcpySession = OrchestratorApiSchemas['ScrcpySessionDto']
export type DeleteAndroidApplicationResponse = OrchestratorApiSchemas['DeleteAndroidApplicationResponseDto']
export interface CreateAndroidApplicationInput {
  name: string
  ownerUserId?: string
  containerImage?: string
  inactivityTimeoutSeconds?: number
  memoryLimitMb?: number
  cpuLimitCpus?: number
  containerArgs?: string
  uploadedApkId?: string
  networkPolicyEnabled?: boolean
  networkPolicyAllowInternet?: boolean
  networkPolicyAllowCidrs?: string[]
  /** The egress gateway to route the device through from its first start. Omitted or null is Direct. */
  egressGatewayId?: string | null
}

export type CreateApplicationActionInput = Omit<CreateAndroidApplicationInput, 'ownerUserId'>
export const unconfirmedAppCreationMessage =
  'We could not confirm creation. ' + `Check ${inventoryLabels.managed} before trying again.`
export type CloneApplicationInput = OrchestratorApiSchemas['CloneAndroidApplicationDto']
export type UpdateAndroidApplicationInput = OrchestratorApiSchemas['UpdateAndroidApplicationDto']
export type UpdateNetworkPolicyInput = OrchestratorApiSchemas['UpdateNetworkPolicyDto']

export interface ScrcpySessionAccess {
  control?: boolean
  clipboard?: boolean
  screenshot?: boolean
}

/** The stream the viewer will request, so the display can start capturing it while the viewer loads. */
export interface ViewerStreamPrewarm {
  /** Bits per second. */
  bitrate: number
  audio: boolean
}

export type SwitchApplicationProfileInput = Partial<OrchestratorApiSchemas['SwitchApplicationProfileDto']>
