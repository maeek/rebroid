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
import type {
  MachineReading,
  MachineStopResult,
} from '../../workflow-targets/contracts/machine-ports';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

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

const readable: Record<MachineReading['state'], string> = {
  running: 'running',
  paused: 'paused',
  'shut-off': 'shut off',
  restarting: 'restarting',
  other: 'between two states',
};

const stopSummaries: Record<MachineStopResult, string> = {
  'already-off': 'The machine is already off.',
  off: 'Turned the machine off.',
  requested: 'Asked the machine to shut down.',
};

/** Steps that switch the machine a workflow runs on, or wait for what it does. */
export const createMachineAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'machine.start',
      label: 'Start machine',
      description:
        'Starts the machine. Succeeds immediately if it is already running. The guest may still be starting afterwards.',
      on: {
        container: {
          description:
            'Starts the container. Succeeds immediately if it is already running.',
        },
        'container-workspace': {
          description:
            'Starts the container and waits until it is running. The first start may download its image. Succeeds immediately if it is already running.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['start'],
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
        const { alreadyRunning } = await power.start(abortSignal);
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
      on: {
        container: {
          description:
            'Stops the container. The engine kills it when its stop timeout runs out. A container set to be removed when it stops is deleted.',
          losesData: true,
        },
        'container-workspace': {
          description:
            'Stops the container and waits until it is off. Files that its workspace does not keep are deleted.',
          losesData: true,
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['stop'],
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        return { summary: stopSummaries[await power.shutdown(abortSignal)] };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.forceOff',
      label: 'Force off machine',
      description:
        'Powers off the machine immediately, without shutting down the guest.',
      on: {
        container: {
          description:
            'Kills the container immediately. A container set to be removed when it stops is deleted.',
        },
        'container-workspace': {
          description:
            'Stops the container, the same way as the shutdown step. Files that its workspace does not keep are deleted.',
        },
      },
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['stop'],
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        return { summary: stopSummaries[await power.forceOff(abortSignal)] };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.restart',
      label: 'Restart machine',
      description:
        'Asks the guest to restart and does not wait until it is up again.',
      on: {
        container: {
          description: 'Restarts the container, or starts it when it is off.',
        },
        'container-workspace': {
          description:
            'Stops the container and starts it again. Files that its workspace does not keep are deleted.',
          losesData: true,
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['restart'],
      schema: noInput,
      execute: async (_input, { power, abortSignal }) => {
        const result = await power.restart(abortSignal);
        return {
          summary:
            result === 'restarted'
              ? 'Restarted the machine.'
              : 'Asked the machine to restart.',
        };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.pause',
      label: 'Pause machine',
      description:
        'Freezes the machine and keeps its memory. Succeeds immediately if it is already paused.',
      on: {
        container: {
          description:
            'Freezes every process of the container and keeps its memory. Fails when the container is off.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['pause'],
      schema: noInput,
      outputs: [
        {
          key: 'alreadyPaused',
          label: 'Already paused',
          type: 'boolean',
          description: 'Whether the machine was paused before this step.',
        },
      ],
      execute: async (_input, { power, abortSignal }) => {
        const { alreadyPaused } = await power.pause(abortSignal);
        return {
          summary: alreadyPaused
            ? 'The machine is already paused.'
            : 'Paused the machine.',
          data: { alreadyPaused },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.resume',
      label: 'Resume machine',
      description:
        'Resumes a paused machine. Succeeds immediately if it is already running.',
      on: {
        container: {
          description:
            'Resumes a paused container. Fails when the container is off.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['resume'],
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
        const { alreadyRunning } = await power.resume(abortSignal);
        return {
          summary: alreadyRunning
            ? 'The machine already runs.'
            : 'Resumed the machine.',
          data: { alreadyRunning },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.reset',
      label: 'Reset machine',
      description:
        'Resets the machine immediately, without shutting down the guest. Unsaved data in the guest is lost.',
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['reset'],
      schema: noInput,
      execute: async (_input, { reset, abortSignal }) => {
        await reset.reset(abortSignal);
        return { summary: 'Reset the machine.' };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.readState',
      label: 'Read machine state',
      description:
        'Reads whether the machine is running, paused or off, so that later steps can branch on it.',
      on: {
        container: {
          description:
            'Reads whether the container is running, paused or off, and its health status.',
        },
        'container-workspace': {
          description:
            'Reads whether the container is running or off, so that later steps can branch on it.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['state'],
      schema: noInput,
      outputs: [
        {
          key: 'state',
          label: 'State',
          type: 'string',
          description: 'running, paused, shut-off, restarting or other.',
        },
        {
          key: 'health',
          label: 'Health',
          type: 'string',
          description:
            'What the health check of a container says: healthy, unhealthy or starting. Empty without one.',
        },
      ],
      execute: async (_input, { state: machine, abortSignal }) => {
        const { state, health } = await machine.read(abortSignal);
        return {
          summary: `The machine is ${readable[state]}${health ? ` and ${health}` : ''}.`,
          data: { state, health: health ?? '' },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.waitForState',
      label: 'Wait for machine state',
      description:
        'Waits until the machine is running, shut off, or its guest agent answers. Running does not mean that the desktop is ready. A crashed machine counts as shut off.',
      on: {
        container: {
          description:
            'Waits until the container is running, shut off, or passes its health check.',
        },
        'container-workspace': {
          description:
            'Waits until the container is running or off. Running does not mean that its app is ready.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['state'],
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
        await machine.waitFor(state, {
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
        'Takes a snapshot of the disks, and of the memory while the machine runs. Fails when the machine has a snapshot with this name.',
      requiredPermissions: ['automations:run'],
      needs: ['snapshots'],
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
        await snapshots.create(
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
      losesData: true,
      needs: ['snapshots'],
      schema: z.object({
        name: snapshotName.describe('The name of the snapshot to return to.'),
      }),
      execute: async ({ name }, { snapshots, abortSignal }) => {
        await snapshots.revert(name, abortSignal);
        return { summary: `Reverted to the snapshot "${name}".` };
      },
    }),
    defineAutomationCommand({
      uses: 'machine.deleteSnapshot',
      label: 'Delete snapshot',
      description:
        'Deletes a snapshot for good. The machine keeps its current state. Fails when it has no snapshot with this name.',
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['snapshots'],
      schema: z.object({
        name: snapshotName.describe('The name of the snapshot to delete.'),
      }),
      execute: async ({ name }, { snapshots, abortSignal }) => {
        await snapshots.delete(name, abortSignal);
        return { summary: `Deleted the snapshot "${name}".` };
      },
    }),
  ];
