import { it, expect } from 'vitest';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  describeFeatureGuardSweep,
  handlersOpenWith,
  type FeatureGuardSweepEntry,
} from '../../feature-flags/testing/feature-guard-sweep';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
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

const openWith = (...on: FeatureFlagKey[]) =>
  controllers
    .filter((controller) => !ungated.includes(controller))
    .flatMap((controller) =>
      handlersOpenWith(controller, on).map(
        (handler) => `${controller.name}.${handler}`,
      ),
    )
    .sort();
const ofHosts = (handlers: string[]) =>
  handlers.map((handler) => `${HostsController.name}.${handler}`);

it('opens for Docker and agents only what adds, names and removes a host', () => {
  expect(openWith('feature.docker', 'feature.agents')).toEqual(
    ofHosts(['agentCommand', 'create', 'enrol', 'list', 'remove', 'update']),
  );
});

it('removes a host while agents are off, and adds or connects none', () => {
  expect(openWith('feature.docker')).toEqual(
    ofHosts(['list', 'remove', 'update']),
  );
  const openWithMachines = openWith('feature.virtual-machines');
  for (const closed of ofHosts(['reconnect', 'rekey', 'publicKey']))
    expect(openWithMachines).not.toContain(closed);
});
