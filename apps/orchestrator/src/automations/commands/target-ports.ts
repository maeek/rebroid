import { ConflictException } from '@nestjs/common';
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import type {} from '../../android-apps/contracts/android-apps-automation.port';
import type {} from '../../docker/contracts/container-commands.port';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';

/** The port that brings a capability. */
const portOf = {
  state: 'state',
  start: 'power',
  stop: 'power',
  restart: 'power',
  pause: 'power',
  resume: 'power',
  reset: 'reset',
  snapshots: 'snapshots',
  screen: 'screen',
  pointer: 'pointer',
  text: 'text',
  'desktop-input': 'desktopInput',
  clipboard: 'clipboard',
  // The agent sees the machine through its screen. What it does are steps of their own.
  ai: 'screen',
  exec: 'commands',
  logs: 'logs',
  shell: 'shell',
  files: 'files',
  'manage-files': 'files',
  network: 'network',
  android: 'android',
  'android-apps': 'androidApps',
  'android-install': 'androidApps',
  'android-ui': 'androidUi',
  'ui-elements': 'screen',
  'device-log': 'deviceLog',
  'android-system': 'androidSystem',
} as const satisfies Record<TargetCapability, keyof TargetAdapters>;

/** The ports that a command with these needs gets. */
export type PortsFor<Need extends TargetCapability> = Required<
  Pick<TargetAdapters, (typeof portOf)[Need]>
>;

/** Whether the target has a port for each of these needs. */
export const hasPortsFor = (
  adapters: TargetAdapters,
  needs: readonly TargetCapability[],
) => needs.every((need) => adapters[portOf[need]] !== undefined);

/** Hands a command the ports it declared, and refuses it on a target without them. */
export const portsFor = <Need extends TargetCapability>(
  adapters: TargetAdapters,
  uses: string,
  needs: readonly Need[],
): PortsFor<Need> => {
  if (!hasPortsFor(adapters, needs))
    throw new ConflictException(
      `Command "${uses}" is not available on this machine.`,
    );
  return Object.fromEntries(
    needs.map((need) => [portOf[need], adapters[portOf[need]]]),
  ) as PortsFor<Need>;
};
