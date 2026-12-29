import { containerCommandUses } from '@rebroid/core/automation/command-registry';
import { commandExitMessage } from '@rebroid/core/automation/container-failures';
import { z } from 'zod';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

const maxCommandBytes = 16 * 1024;
const accountPart = '[a-zA-Z0-9_][a-zA-Z0-9_.-]*';

const withoutNul = z
  .string()
  .max(4_096)
  .refine((text) => !text.includes('\0'), 'A NUL character is not allowed.');

const commandSchema = z.object({
  command: z
    .array(withoutNul)
    .min(1)
    .max(64)
    .refine(([program]) => program !== '', 'The program is required.')
    .refine(
      (parts) => Buffer.byteLength(parts.join('')) <= maxCommandBytes,
      'The program and its arguments are limited to 16 KiB together.',
    )
    .describe(
      'The program and its arguments, one entry each. No shell is added.',
    ),
  user: z
    .string()
    .max(128)
    .regex(
      new RegExp(`^${accountPart}(?::${accountPart})?$`),
      'The user must be a name or an id, with an optional group after a colon.',
    )
    .optional()
    .describe('The user to run as. Defaults to the user of the container.'),
  workingDirectory: withoutNul
    .refine((path) => path.startsWith('/'), 'The folder must be absolute.')
    .optional()
    .describe('The folder to run in. Defaults to the folder of the container.'),
  timeoutMs: z
    .int()
    .min(1_000)
    .max(3_600_000)
    .default(60_000)
    .describe('How long to wait for the command to end.'),
});

/** Steps that only containers have. */
export const createContainerAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: containerCommandUses,
      label: 'Run command in container',
      description:
        'Runs a program with its arguments. No shell is added. The step fails when the exit code is not 0, and the output is saved in the run.',
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['exec'],
      schema: commandSchema,
      outputs: [
        {
          key: 'exitCode',
          label: 'Exit code',
          type: 'number',
          description: 'How the program ended. 0 means success.',
        },
        {
          key: 'stdout',
          label: 'Standard output',
          type: 'string',
          description: 'The newest 16 KiB of the standard output.',
        },
        {
          key: 'stderr',
          label: 'Error output',
          type: 'string',
          description: 'The newest 16 KiB of the error output.',
        },
        {
          key: 'outputTruncated',
          label: 'Output shortened',
          type: 'boolean',
          description: 'Whether older output was left out.',
        },
        {
          key: 'outputIsText',
          label: 'Output is text',
          type: 'boolean',
          description: 'Whether the output is text. Other output is not saved.',
        },
      ],
      execute: async ({ timeoutMs, ...command }, { commands, abortSignal }) => {
        const output = await commands.run(command, {
          timeoutMs,
          signal: abortSignal,
        });
        const data = { ...output };
        if (output.exitCode !== 0)
          throw new TargetOperationError(
            commandExitMessage(output.exitCode),
            'failed',
            { data },
          );
        return { summary: commandExitMessage(0), data };
      },
    }),
    defineAutomationCommand({
      uses: 'container.readLogs',
      label: 'Read container log',
      description:
        'Reads the newest lines that the container wrote to its log, also when it is off. The lines are saved in the run.',
      requiredPermissions: ['automations:run'],
      needs: ['logs'],
      schema: z.object({
        lines: z
          .int()
          .min(1)
          .max(1_000)
          .default(100)
          .describe('How many of the newest lines to read.'),
      }),
      outputs: [
        {
          key: 'log',
          label: 'Log',
          type: 'string',
          description:
            'The lines, the newest last. Older lines are left out when they are longer than 64 KiB together.',
        },
        {
          key: 'lineCount',
          label: 'Number of lines',
          type: 'number',
          description: 'How many lines were read.',
        },
      ],
      execute: async ({ lines }, { logs, abortSignal }) => {
        const read = await logs.read({ tail: lines, signal: abortSignal });
        return {
          summary: read.length
            ? `Read ${read.length} line(s) of the log.`
            : 'The log is empty.',
          data: { log: read.join('\n'), lineCount: read.length },
        };
      },
    }),
  ];
