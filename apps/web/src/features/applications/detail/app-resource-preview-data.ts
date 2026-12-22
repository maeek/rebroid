import { previewFeature } from '@/shared/testing/preview-features'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

export const appResourcePreviewFeatures: FeatureFlagManifest = {
  revision: 1,
  features: [
    previewFeature('feature.ai', 'automations'),
    previewFeature('feature.workflows', 'automations'),
    previewFeature('feature.firewall', 'network-policy'),
    previewFeature('feature.egress-gateways', 'network-policy'),
    previewFeature('feature.display-webrtc', 'display')
  ]
}

export const dockedViewerPreviewFeatures: FeatureFlagManifest = {
  ...appResourcePreviewFeatures,
  features: [...appResourcePreviewFeatures.features, previewFeature('feature.display-virtual', 'display')]
}

export const previewApp: AppDefinition = {
  id: 'preview-app',
  name: 'Inventory worker',
  icon: null,
  running: false,
  status: 'error',
  lifecycleStage: 'error',
  statusMessage: 'Android did not finish starting.',
  statusDetail: null,
  ownerUserId: 'preview-owner',
  containerImage: 'redroid/redroid:14.0.0-latest',
  runtimeKind: 'redroid',
  containerName: 'inventory-worker',
  containerId: null,
  networkName: 'apps',
  volumeName: 'inventory-data',
  profileName: 'default',
  profileMode: 'persistent',
  memoryLimitMb: 2048,
  cpuLimitCpus: 2,
  containerArgs: null,
  recreateContainerOnNextStart: true,
  networkPolicyEnabled: true,
  networkPolicyAllowCidrs: ['10.0.0.0/24'],
  networkPolicyAllowInternet: false,
  networkPolicyResult: null,
  networkPolicyAppliedAt: null,
  egressRoute: null,
  apkOriginalName: 'inventory.apk',
  apkPackageName: 'com.example.inventory',
  apkFilePath: null,
  uploadedApkId: null,
  scrcpyTransport: 'websocket',
  adbPort: 5555,
  inactivityTimeoutSeconds: 900,
  createdAt: new Date('2026-11-07T10:00:00Z'),
  updatedAt: new Date('2026-11-07T10:05:00Z'),
  imagePullProgress: null,
  failure: {
    code: 'operation_timed_out',
    operation: 'start',
    stage: 'android_booting',
    retryable: true,
    technical: 'Android did not report boot completion before the startup deadline.',
    exitCode: null,
    occurredAt: '2026-11-07T10:05:00.000Z',
    cause: null
  },
  apk: { version: '1.0' },
  savedProfiles: []
}
