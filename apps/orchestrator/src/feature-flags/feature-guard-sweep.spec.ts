import { AndroidAppsController } from '../android-apps/controllers/android-apps.controller';
import { ExternalAndroidDevicesController } from '../android-apps/external/devices/external-android-devices.controller';
import { ExternalDeviceViewerController } from '../android-apps/external/devices/external-device-viewer.controller';
import { ExternalViewerAdministrationController } from '../android-apps/external/devices/external-viewer-administration.controller';
import { AndroidAppsLifecycleController } from '../android-apps/lifecycle/controllers/android-apps-lifecycle.controller';
import { AndroidAppsNetworkController } from '../android-apps/network/controllers/android-apps-network.controller';
import { AndroidAppsRuntimeSnapshotController } from '../android-apps/runtime/controllers/android-apps-runtime-snapshot.controller';
import { AndroidAppsRuntimeController } from '../android-apps/runtime/controllers/android-apps-runtime.controller';
import { AndroidAppsViewerController } from '../android-apps/viewer/controllers/android-apps-viewer.controller';
import { ContainerImagesController } from '../container-images/container-images.controller';
import { DockerContainerEditsController } from '../docker-maintenance/containers/controllers/docker-container-edits.controller';
import { DockerContainerUpdatesController } from '../docker-maintenance/containers/controllers/docker-container-updates.controller';
import { DockerMaintenanceContainersController } from '../docker-maintenance/containers/controllers/docker-maintenance-containers.controller';
import { DockerMaintenanceImagesController } from '../docker-maintenance/images/controllers/docker-maintenance-images.controller';
import { DockerMaintenanceNetworksController } from '../docker-maintenance/networks/controllers/docker-maintenance-networks.controller';
import { DockerMaintenanceVolumesController } from '../docker-maintenance/volumes/controllers/docker-maintenance-volumes.controller';
import { EgressGatewaysController } from '../egress-gateways/controllers/egress-gateways.controller';
import { SettingsController } from '../settings/settings.controller';
import { WorkflowWebhooksController } from '../automations/controllers/workflow-webhooks.controller';
import {
  describeFeatureGuardSweep,
  type FeatureGuardSweepEntry,
} from './testing/feature-guard-sweep';

// The Docker module's own controllers are swept beside them, in docker/docker-feature-guards.spec.ts.
const sweep: FeatureGuardSweepEntry[] = [
  [
    'Docker containers',
    DockerMaintenanceContainersController,
    'feature.docker',
    null,
  ],
  [
    'Docker container updates',
    DockerContainerUpdatesController,
    'feature.docker',
    null,
  ],
  [
    'Docker container edits',
    DockerContainerEditsController,
    'feature.docker',
    null,
  ],
  ['Docker images', DockerMaintenanceImagesController, 'feature.docker', null],
  [
    'Docker networks',
    DockerMaintenanceNetworksController,
    'feature.docker',
    null,
  ],
  [
    'Docker volumes',
    DockerMaintenanceVolumesController,
    'feature.docker',
    null,
  ],
  [
    'Container image pulls',
    ContainerImagesController,
    'feature.docker',
    ['startPull', 'getPull'],
  ],
  [
    'Image builds',
    ContainerImagesController,
    'feature.image-builder',
    [
      'uploadBuildContextFile',
      'removeBuildContextFile',
      'createRecipe',
      'startGappsBuild',
      'clearGappsCache',
      'startBuild',
    ],
  ],
  [
    'Egress gateways',
    EgressGatewaysController,
    'feature.egress-gateways',
    ['candidates', 'create', 'attachPlan', 'attach', 'rebuild', 'test'],
  ],
  [
    'Webhooks',
    WorkflowWebhooksController,
    'feature.workflows',
    ['create', 'copyUrl', 'rename', 'updateSettings', 'rotate'],
  ],
  [
    'AI providers',
    SettingsController,
    'feature.ai',
    [
      'createAiProvider',
      'checkAiProviderCandidateHealth',
      'updateAiProvider',
      'deleteAiProvider',
      'downloadAiProviderModel',
    ],
  ],
  ['Managed devices', AndroidAppsController, 'feature.android', null],
  [
    'Managed device lifecycle',
    AndroidAppsLifecycleController,
    'feature.android',
    null,
  ],
  [
    'Managed device runtime',
    AndroidAppsRuntimeController,
    'feature.android',
    null,
  ],
  [
    'Managed device snapshots',
    AndroidAppsRuntimeSnapshotController,
    'feature.android',
    null,
  ],
  [
    'Managed device viewer',
    AndroidAppsViewerController,
    'feature.android',
    null,
  ],
  [
    'Managed device network',
    AndroidAppsNetworkController,
    'feature.android',
    ['updateNetworkPolicy', 'applyNetworkPolicy'],
  ],
  [
    'External devices',
    ExternalAndroidDevicesController,
    'feature.android',
    null,
  ],
  [
    'External device viewers',
    ExternalDeviceViewerController,
    'feature.android',
    null,
  ],
  [
    'External viewer administration',
    ExternalViewerAdministrationController,
    'feature.android',
    // Not the revocation, which must finish while Android is off.
    ['list', 'release'],
  ],
];

describeFeatureGuardSweep('feature guard sweep', sweep);
