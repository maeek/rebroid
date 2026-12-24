import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import type {
  AndroidDevice,
  AndroidDeviceCommandResult,
  AndroidDeviceDetailState,
  AndroidDeviceFailure,
  CreateAndroidDevice
} from '@rebroid/core/contracts/android-devices'
import type { SendViewerControl } from '@rebroid/core/contracts/android-runtime'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type {
  AndroidDeviceDetailState as AndroidApplicationDetailState,
  AndroidDeviceFailure as AndroidApplicationFailure,
  AndroidDeviceStatusDetail as AndroidApplicationStatusDetail,
  AndroidDeviceSummary as AndroidApplicationSummary,
  AndroidImagePullProgress,
  CloneAndroidDevice as CloneApplicationInput,
  CreateAndroidDevice as CreateAndroidApplicationInput,
  SwitchAndroidDeviceProfile as SwitchApplicationProfileInput,
  UpdateAndroidDevice as UpdateAndroidApplicationInput,
  UpdateAndroidDeviceNetworkPolicy as UpdateNetworkPolicyInput
} from '@rebroid/core/contracts/android-devices'
export type {
  CreateRuntimeDirectory as CreateApplicationRuntimeDirectoryInput,
  RenameRuntimeFile as RenameApplicationRuntimeFileInput,
  RuntimeFile as ApplicationRuntimeFile,
  RuntimeFileDownload as ApplicationRuntimeFileDownload,
  RuntimeFileUpload as ApplicationRuntimeFileUpload,
  RuntimeLog as ApplicationLog,
  RuntimeSnapshot as ApplicationRuntimeSnapshot,
  ScrcpySession
} from '@rebroid/core/contracts/android-runtime'
export type {
  /** The egress gateway a device reaches the internet through, with its state. Null is Direct. */
  EgressRoute as AndroidEgressRoute,
  NetworkPolicyResult as AndroidNetworkPolicyResult
} from '@rebroid/core/contracts/shared-answers'

export type AndroidApplication = AndroidDevice & { ownerDisplayName?: string | null }

export type FirewallPolicyApplication = Pick<AndroidApplication, 'id' | 'name' | 'ownerUserId'> & {
  ownerUsername?: string
  status: Pick<AndroidApplication['status'], 'currentStatus'>
  network: Pick<AndroidApplication['network'], 'policy'>
}

export type ApplicationPowerAcknowledgement = Pick<
  AndroidDeviceCommandResult,
  'status' | 'lifecycleStage' | 'message' | 'profile'
>
export type ApplicationName = Pick<AndroidApplication, 'id' | 'name'>
export type ApplicationDetailRefresh = {
  app: AndroidApplication | null
  state: AndroidDeviceDetailState | null
}

export type AndroidApplicationStatus = AndroidApplication['status']['currentStatus']
export type AndroidApplicationLifecycleStage = AndroidApplication['status']['lifecycleStage']
export type ApplicationFailureCode = AndroidDeviceFailure['code']
export type ApplicationFailureOperation = AndroidDeviceFailure['operation']
export type ApplicationProfileMode = AndroidApplication['storage']['profileMode']
export type ScrcpyTransport = AndroidApplication['runtime']['scrcpyTransport']
export type UploadedApk = OrchestratorApiSchemas['UploadedApkResponseDto']
export type ApplicationViewerControlCommand = SendViewerControl['command']

export type CreateApplicationActionInput = Omit<CreateAndroidDevice, 'ownerUserId'>
export const unconfirmedAppCreationMessage =
  'We could not confirm creation. ' + `Check ${inventoryLabels.managed} before trying again.`

export interface ScrcpySessionAccess {
  control?: boolean
  clipboard?: boolean
  screenshot?: boolean
}

/** The stream the viewer will request, so the display can start capturing it while the viewer loads. */
export interface ViewerStreamRequest {
  /** Bits per second. */
  bitrate: number
  audio: boolean
}
