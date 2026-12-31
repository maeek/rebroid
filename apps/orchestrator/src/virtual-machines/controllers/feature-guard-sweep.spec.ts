import { it, expect } from 'vitest';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  handlersOpenWith,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import { VirtualMachinesModule } from '../virtual-machines.module';
import { HostsController } from './hosts.controller';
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

it('opens for Docker alone only what adds, names and removes a host', () => {
  const open = controllers
    .filter((controller) => !ungated.includes(controller))
    .flatMap((controller) =>
      handlersOpenWith(controller, ['feature.docker']).map(
        (handler) => `${controller.name}.${handler}`,
      ),
    );
  expect(open.sort()).toEqual(
    ['agentCommand', 'create', 'enrol', 'list', 'remove', 'update'].map(
      (handler) => `${HostsController.name}.${handler}`,
    ),
  );
});
