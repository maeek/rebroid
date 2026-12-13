import type {
  AndroidApplicationFailure,
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
  AndroidApplicationStatusDetail,
  AndroidEgressRoute,
  AndroidImagePullProgress,
  AndroidNetworkPolicyResult,
  ApplicationProfileMode,
  ScrcpyTransport
} from '@/shared/contracts/application'
import type { RuntimeImageKind } from '@rebroid/core/android/redroid-runtime'

export interface AppDefinition {
  id: string
  name: string
  icon: string | null
  running: boolean
  status: AndroidApplicationStatus
  lifecycleStage: AndroidApplicationLifecycleStage
  statusMessage: string | null
  statusDetail: AndroidApplicationStatusDetail | null
  ownerUserId: string | null
  ownerDisplayName?: string | null
  containerImage: string
  runtimeKind?: RuntimeImageKind
  containerName: string
  containerId: string | null
  networkName: string
  volumeName: string
  profileName: string | null
  memoryLimitMb: number | null
  cpuLimitCpus: number | null
  containerArgs: string | null
  recreateContainerOnNextStart: boolean
  networkPolicyEnabled: boolean
  networkPolicyAllowInternet: boolean
  networkPolicyAllowCidrs: string[]
  networkPolicyResult: AndroidNetworkPolicyResult | null
  networkPolicyAppliedAt: Date | null
  /** The egress gateway the device reaches the internet through. Null is Direct. */
  egressRoute: AndroidEgressRoute | null
  apkOriginalName: string | null
  apkPackageName: string | null
  apkFilePath: string | null
  uploadedApkId: string | null
  scrcpyTransport: ScrcpyTransport
  adbPort: number
  inactivityTimeoutSeconds: number
  lastStartedAt?: Date
  lastStoppedAt?: Date
  provisioningStartedAt?: Date
  provisioningCompletedAt?: Date
  createdAt: Date
  updatedAt: Date
  detailRevision?: string
  imagePullProgress: AndroidImagePullProgress | null
  failure: AndroidApplicationFailure | null
  apk: {
    version: string
    newVersion?: string
  }
  container?: {
    persistentStorage?: boolean
    internetAccess?: boolean
  }
  runtime?: {
    version: string
    arguments?: string
  }
  profileMode: ApplicationProfileMode
  savedProfiles: Array<{ mode: ApplicationProfileMode; name: string }>
}
