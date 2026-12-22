import { describeFeatureGuardSweep } from '../feature-flags/testing/feature-guard-sweep';
import { DockerOperationSettingsController } from './engine/controllers/docker-operation-settings.controller';
import { DockerSidecarController } from './sidecar/controllers/docker-sidecar.controller';

describeFeatureGuardSweep('Docker module feature guards', [
  [
    'Docker operation limits',
    DockerOperationSettingsController,
    'feature.docker',
    null,
  ],
  [
    'Display sidecar administration',
    DockerSidecarController,
    'feature.android',
    // Not the revocation, which must finish while Android is off.
    ['health', 'repair', 'listSessions', 'releaseSession'],
  ],
]);
