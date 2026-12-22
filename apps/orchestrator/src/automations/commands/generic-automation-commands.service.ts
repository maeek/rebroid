import { screenshotCommand } from './screenshot-command';
import { Injectable } from '@nestjs/common';
import {
  findUiTextTarget,
  hasCompleteUiHierarchy,
} from '@rebroid/core/android/ui-text';
import { z } from 'zod';
import { fileSchema } from './android-automation-command-schemas';
import {
  AutomationCommandContext,
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

const textSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(500)
    .refine((text) => Boolean(text.trim())),
  match: z.enum(['exact', 'contains']).default('exact'),
  source: z.enum(['label', 'xml']).default('label'),
});

const readUiXml = async ({
  app,
  adb,
  abortSignal,
}: AutomationCommandContext) => {
  const dump = await adb.dumpUi(app, abortSignal);
  abortSignal?.throwIfAborted();
  if (
    dump.status !== 'available' ||
    !dump.xml ||
    !hasCompleteUiHierarchy(dump.xml)
  ) {
    throw new Error('Android UI hierarchy is unavailable.');
  }
  return dump.xml;
};

const assertText =
  (present: boolean) =>
  async (
    { text, match = 'exact', source = 'label' }: z.output<typeof textSchema>,
    context: AutomationCommandContext,
  ) => {
    const xml = await readUiXml(context);
    const found =
      source === 'xml'
        ? match === 'exact'
          ? xml === text
          : xml.includes(text)
        : findUiTextTarget(xml, text, match, { requireEnabled: false }) !==
          null;
    if (context.privateTextAssertion) {
      if (found !== present) throw new Error('Private text assertion failed.');
      return { summary: 'Private text assertion succeeded.' };
    }
    if (found !== present)
      throw new Error(
        present ? `Text "${text}" was not found.` : `Text "${text}" was found.`,
      );
    return {
      summary: present
        ? `Text "${text}" exists.`
        : `Text "${text}" is missing.`,
    };
  };

@Injectable()
export class GenericAutomationCommandsService {
  list(): AutomationCommandDefinition[] {
    return [
      defineAutomationCommand({
        uses: 'assert.textExists',
        label: 'Assert text exists',
        description:
          'Fails unless a visible label matches in the current Android UI hierarchy.',
        requiredPermissions: ['automations:run'],
        schema: textSchema,
        execute: assertText(true),
      }),
      defineAutomationCommand({
        uses: 'assert.textMissing',
        label: 'Assert text missing',
        description:
          'Fails when a visible label matches in the current Android UI hierarchy.',
        requiredPermissions: ['automations:run'],
        schema: textSchema,
        execute: assertText(false),
      }),
      defineAutomationCommand({
        uses: 'assert.fileExists',
        label: 'Assert file exists',
        description: 'Fails unless a device file exists.',
        requiredPermissions: ['automations:run'],
        schema: fileSchema,
        execute: async ({ path }, { app, adb, abortSignal }) => {
          if (!(await adb.fileExists(app, path, abortSignal))) {
            throw new Error(`File "${path}" was not found.`);
          }
          return { summary: `File "${path}" exists.` };
        },
      }),
      defineAutomationCommand({
        uses: 'flow.stop',
        label: 'Stop',
        description: 'Stops the automation successfully at this step.',
        requiredPermissions: ['automations:run'],
        needs: [],
        schema: z.object({ reason: z.string().max(500).optional() }),
        outputs: [
          {
            key: 'stop',
            label: 'Stopped',
            type: 'boolean',
            description: 'Whether this step requested a successful stop.',
          },
        ],
        execute: async ({ reason }: { reason?: string }) => {
          return {
            summary: reason ? `Stopped: ${reason}` : 'Stopped automation.',
            data: { stop: true },
          };
        },
      }),
      defineAutomationCommand({
        uses: 'flow.fail',
        label: 'Fail',
        description: 'Fails the automation intentionally.',
        requiredPermissions: ['automations:run'],
        needs: [],
        schema: z.object({ reason: z.string().min(1).max(500) }),
        execute: async ({ reason }: { reason: string }) => {
          throw new Error(reason);
        },
      }),
      defineAutomationCommand({
        uses: 'debug.log',
        label: 'Debug log',
        description: 'Records a message in the run step results.',
        requiredPermissions: ['automations:run'],
        needs: [],
        schema: z.object({ message: z.string().max(2_000) }),
        execute: async ({ message }: { message: string }) => ({
          summary: message,
        }),
      }),
      defineAutomationCommand({
        uses: 'artifact.saveScreenshot',
        label: 'Save screenshot artifact',
        description: 'Captures a screenshot into the run step output.',
        requiredPermissions: ['automations:run'],
        ...screenshotCommand('Screenshot artifact saved.'),
      }),
    ];
  }
}
