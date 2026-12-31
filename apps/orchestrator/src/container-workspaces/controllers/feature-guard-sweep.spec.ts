import { it, expect } from 'vitest';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import { ContainerWorkspacesModule } from '../container-workspaces.module';
import { WorkspaceStreamRevocationController } from '../streams/workspace-stream-revocation.controller';
import { ContainerWorkspaceOwnersController } from './container-workspace-owners.controller';

/** Web calls these while the feature is off: account changes and removal must finish. */
const ungated: unknown[] = [
  ContainerWorkspaceOwnersController,
  WorkspaceStreamRevocationController,
];

const controllers = Reflect.getMetadata(
  MODULE_METADATA.CONTROLLERS,
  ContainerWorkspacesModule,
) as FeatureGuardSweepEntry[1][];

describeFeatureGuardSweep(
  'container workspace routes',
  controllers
    .filter((controller) => !ungated.includes(controller))
    .map((controller) => [
      controller.name,
      controller,
      'feature.container-workspaces',
      null,
    ]),
);

it('serves the routes that work while the feature is off', () => {
  expect(controllers).toEqual(expect.arrayContaining(ungated));
});
