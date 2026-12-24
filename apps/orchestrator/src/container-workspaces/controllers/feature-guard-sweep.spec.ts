import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import { ContainerWorkspacesModule } from '../container-workspaces.module';

const controllers = Reflect.getMetadata(
  MODULE_METADATA.CONTROLLERS,
  ContainerWorkspacesModule,
) as FeatureGuardSweepEntry[1][];

describeFeatureGuardSweep(
  'container workspace routes',
  controllers.map((controller) => [
    controller.name,
    controller,
    'feature.container-workspaces',
    null,
  ]),
);
