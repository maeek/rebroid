import { ConflictException } from '@nestjs/common';
import { z } from 'zod';
import {
  awaitedMachineStates,
  type AwaitedMachineState,
} from '../../workflow-targets/contracts/machine-ports';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

const minWaitMs = 1_000;
const maxWaitMs = 1_800_000;
const defaultWaitMs = 300_000;

const noInput = z.object({});

/** The step executor hands a command every port it needs. */
const given = <Port>(port: Port | undefined): Port => {
  if (!port)
    throw new ConflictException('This step is not available on this machine.');
  return port;
};

const reached: Record<AwaitedMachineState, string> = {
  running: 'The machine is running.',
  'shut-off': 'The machine is shut off.',
  'guest-agent': 'The guest agent answers.',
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
  ];
