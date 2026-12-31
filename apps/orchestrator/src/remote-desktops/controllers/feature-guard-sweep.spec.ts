import { it, expect } from 'vitest';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import { RemoteDesktopsModule } from '../remote-desktops.module';
import { RemoteDesktopAccountsController } from './remote-desktop-accounts.controller';

const controllers = Reflect.getMetadata(
  MODULE_METADATA.CONTROLLERS,
  RemoteDesktopsModule,
) as FeatureGuardSweepEntry[1][];

describeFeatureGuardSweep(
  'remote desktop routes',
  controllers
    .filter((controller) => controller !== RemoteDesktopAccountsController)
    .map((controller) => [
      controller.name,
      controller,
      'feature.remote-desktops',
      null,
    ]),
);

it('serves the routes that web calls while the feature is off', () => {
  expect(controllers).toContain(RemoteDesktopAccountsController);
});
