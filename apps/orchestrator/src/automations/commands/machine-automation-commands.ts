import {
  awaitedMachineStates,
  type AwaitedMachineState,
} from '@rebroid/core/automation/target-capabilities';
import {
  libvirtNamePattern,
  snapshotDescriptionMaxLength,
  snapshotNameMaxLength,
} from '@rebroid/core/virtual-machines/limits';
import { z } from 'zod';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';
import { given } from './target-port';

const minWaitMs = 1_000;
const maxWaitMs = 1_800_000;
const defaultWaitMs = 300_000;

const noInput = z.object({});

const snapshotName = z
  .string()
  .max(snapshotNameMaxLength)
  .regex(
    libvirtNamePattern,
    'A snapshot name has letters, digits, dots, dashes and underscores, and starts with a letter or digit.',
  );

const reached: Record<AwaitedMachineState, string> = {
  running: 'The machine is running.',
  'shut-off': 'The machine is shut off.',
  'guest-agent': 'The guest agent answers.',
  healthy: 'The health check passes.',
};

/** Steps that switch the machine a workflow runs on, or wait for what it does. */
export const createMachineAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'machine.start',
      label: 'Start machine',
      description:
        'Starts the machine. Succeeds at once when it already runs. The guest may still be starting afterwards.',
      requiredPermissions: ['automations:run'],
      needs: ['start'],
      editor: { category: 'Power' },
      schema: noInput,
      outputs: [
        {
          key: 'alreadyRunning',
          label: 'Already running',
          type: 'boolean',
          description: 'Whether the machine ran before this step.',
        },
      ],
      execute: async (_input, { power, abortSignal }) => {
        const { alreadyRunning } = await given(power).start(abortSignal);
        return {
          summary: alreadyRunning
            ? 'The machine already runs.'
            : 'Started the machine.',
          data: { alreadyRunning },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.shutdown',
      label: 'Shut down machine',
      description:
        'Asks the guest to shut down and does not wait until the machine is off.',
      requiredPermissions: ['automations:run'],
      needs: ['stop'],
      editor: { category: 'Power' },
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        await given(power).shutdown(abortSignal);
        return { summary: 'Asked the machine to shut down.' };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.forceOff',
      label: 'Force off machine',
      description:
        'Turns the machine off at once, without a shutdown of the guest.',
      requiredPermissions: ['automations:run'],
      needs: ['stop'],
      editor: { category: 'Power' },
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        await given(power).forceOff(abortSignal);
        return { summary: 'Turned the machine off.' };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.restart',
      label: 'Restart machine',
      description:
        'Asks the guest to restart and does not wait until it is up again.',
      requiredPermissions: ['automations:run'],
      needs: ['restart'],
      editor: { category: 'Power' },
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        await given(power).restart(abortSignal);
        return { summary: 'Asked the machine to restart.' };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.waitForState',
      label: 'Wait for machine state',
      description:
        'Waits until the machine is running, shut off, or its guest agent answers. Running does not mean that the desktop is ready. A crashed machine counts as shut off.',
      requiredPermissions: ['automations:run'],
      needs: ['state'],
      editor: { category: 'Power' },
      schema: z.object({
        state: z.enum(awaitedMachineStates).default('running'),
        timeoutMs: z
          .int()
          .min(minWaitMs)
          .max(maxWaitMs)
          .default(defaultWaitMs)
          .describe('How long to wait before the step times out.'),
      }),
      execute: async (
        { state, timeoutMs },
        { state: machine, abortSignal },
      ) => {
        await given(machine).waitFor(state, {
          timeoutMs,
          signal: abortSignal,
        });
        return { summary: reached[state] };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.createSnapshot',
      label: 'Take snapshot',
      description:
        'Takes a snapshot of the disks of the machine, and of its memory while it runs. Fails when the machine has a snapshot with this name.',
      requiredPermissions: ['automations:run'],
      needs: ['snapshots'],
      editor: { category: 'Snapshots' },
      schema: z.object({
        name: snapshotName.describe('The name of the new snapshot.'),
        description: z
          .string()
          .trim()
          .max(snapshotDescriptionMaxLength)
          .optional()
          .describe('What the machine is like at this point.'),
      }),
      execute: async ({ name, description }, { snapshots, abortSignal }) => {
        await given(snapshots).create(
          { name, description: description || undefined },
          abortSignal,
        );
        return { summary: `Took the snapshot "${name}".` };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.revertSnapshot',
      label: 'Revert to snapshot',
      description:
        'Returns the machine to a snapshot and discards its current state: everything written to its disks since then is lost, and its memory too. The snapshot decides whether the machine runs afterwards.',
      requiredPermissions: ['automations:run'],
      needs: ['snapshots'],
      editor: { category: 'Snapshots' },
      schema: z.object({
        name: snapshotName.describe('The name of the snapshot to return to.'),
      }),
      execute: async ({ name }, { snapshots, abortSignal }) => {
        await given(snapshots).revert(name, abortSignal);
        return { summary: `Reverted to the snapshot "${name}".` };
      },
    }),
  ];
