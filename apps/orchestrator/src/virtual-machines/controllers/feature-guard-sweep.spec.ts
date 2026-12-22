import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import { VirtualMachinesModule } from '../virtual-machines.module';
import { MachineOwnersController } from './machine-owners.controller';
import { VmConsoleRevocationController } from './vm-console-revocation.controller';

/** Web calls these while the feature is off: account removal and revocation must finish. */
const ungated: unknown[] = [
  MachineOwnersController,
  VmConsoleRevocationController,
];

const controllers = Reflect.getMetadata(
  MODULE_METADATA.CONTROLLERS,
  VirtualMachinesModule,
) as FeatureGuardSweepEntry[1][];

describeFeatureGuardSweep(
  'virtual machine routes',
  controllers
    .filter((controller) => !ungated.includes(controller))
    .map((controller) => [
      controller.name,
      controller,
      'feature.virtual-machines',
      null,
    ]),
);
