import { normalizedPointToPixels } from '../vision/vision-geometry';
import { z } from 'zod';
import {
  keySchema,
  swipeNormalizedSchema,
  swipeSchema,
  normalizedPointSchema,
  tapSchema,
  textSchema,
} from './android-automation-command-schemas';
import {
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';
import { AutomationCommandFailure } from './automation-command-failure';
import { readDisplaySize } from './read-display-size';

export const createAndroidInputAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'android.tap',
      label: 'Tap',
      description: 'Taps absolute display coordinates.',
      requiredPermissions: ['automations:run'],
      needs: ['android', 'pointer'],
      schema: tapSchema,
      execute: async (input, { pointer, abortSignal }) => {
        await pointer.tap(input.x, input.y, abortSignal);
        return { summary: `Tapped ${input.x}, ${input.y}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'screen.tap',
      label: 'Tap normalized',
      description: 'Taps normalized screen coordinates from 0 to 1.',
      on: {
        'virtual-machine': {
          description:
            'Clicks the left mouse button at a point of the screen, given from 0 to 1.',
        },
        'container-workspace': {
          description: 'Clicks a point of the screen, given from 0 to 1.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['pointer'],
      schema: normalizedPointSchema,
      outputs: [
        {
          key: 'x',
          label: 'X coordinate',
          type: 'number',
          description: 'Resolved pixel X coordinate.',
        },
        {
          key: 'y',
          label: 'Y coordinate',
          type: 'number',
          description: 'Resolved pixel Y coordinate.',
        },
      ],
      editor: {
        inputDefaults: { x: 0.5, y: 0.5 },
        yamlSnippetFields: ['x', 'y'],
      },
      execute: async (input, context) => {
        const { pointer, abortSignal } = context;
        const image = await readDisplaySize(context);
        const point = normalizedPointToPixels(input, image);
        await pointer.tap(point.x, point.y, abortSignal);
        return {
          summary: `Tapped normalized ${input.x}, ${input.y}.`,
          data: { x: point.x, y: point.y },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.swipe',
      label: 'Swipe',
      description: 'Swipes between absolute display coordinates.',
      requiredPermissions: ['automations:run'],
      needs: ['android', 'pointer'],
      schema: swipeSchema,
      execute: async (input, { pointer, abortSignal }) => {
        await pointer.swipe(input, abortSignal);
        return { summary: 'Swipe completed.' };
      },
    }),
    defineAutomationCommand({
      uses: 'screen.swipe',
      label: 'Swipe normalized',
      description:
        'Swipes between start and end points with normalized screen coordinates from 0 to 1.',
      on: {
        'virtual-machine': {
          description:
            'Drags with the left mouse button from a start point to an end point of the screen, given from 0 to 1.',
        },
        'container-workspace': {
          description:
            'Drags with the left mouse button from one point of the screen to another, given from 0 to 1.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['pointer'],
      schema: swipeNormalizedSchema,
      outputs: [
        {
          key: 'x1',
          label: 'Start X coordinate',
          type: 'number',
          description: 'Resolved start pixel X coordinate.',
        },
        {
          key: 'y1',
          label: 'Start Y coordinate',
          type: 'number',
          description: 'Resolved start pixel Y coordinate.',
        },
        {
          key: 'x2',
          label: 'End X coordinate',
          type: 'number',
          description: 'Resolved end pixel X coordinate.',
        },
        {
          key: 'y2',
          label: 'End Y coordinate',
          type: 'number',
          description: 'Resolved end pixel Y coordinate.',
        },
      ],
      editor: {
        inputDefaults: {
          start: { x: 0.5, y: 0.8 },
          end: { x: 0.5, y: 0.2 },
          durationMs: 300,
        },
        yamlSnippetFields: ['start', 'end', 'durationMs'],
      },
      execute: async (input, context) => {
        const { pointer, abortSignal } = context;
        const image = await readDisplaySize(context);
        const start = normalizedPointToPixels(input.start, image);
        const end = normalizedPointToPixels(input.end, image);
        await pointer.swipe(
          {
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
            durationMs: input.durationMs,
          },
          abortSignal,
        );
        return {
          summary: 'Normalized swipe completed.',
          data: {
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
          },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'screen.typeText',
      label: 'Input text',
      description:
        'Types text into the field that has the focus on the screen.',
      on: {
        'container-workspace': {
          description: 'Types text where the cursor is.',
        },
      },
      requiredPermissions: ['automations:run'],
      needs: ['text'],
      schema: textSchema,
      execute: async ({ text }, { text: keyboard, abortSignal }) => {
        await keyboard.type(text, abortSignal);
        return { summary: `Input ${text.length} character(s).` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.key',
      label: 'Key event',
      description: 'Sends an Android key event.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: keySchema,
      execute: async ({ key }, { android, abortSignal }) => {
        await android.key(key, abortSignal);
        return { summary: `Sent key ${key}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'clipboard.write',
      label: 'Set clipboard',
      description: 'Writes text to the clipboard.',
      requiredPermissions: ['automations:run'],
      needs: ['clipboard'],
      schema: textSchema,
      execute: async ({ text }, { clipboard, abortSignal }) => {
        const result = await clipboard.write(text, abortSignal);
        if (!result.supported) {
          throw new AutomationCommandFailure(
            'The machine does not share its clipboard.',
            'unsupported',
          );
        }
        return { summary: `Set clipboard to ${text.length} character(s).` };
      },
    }),
    defineAutomationCommand({
      uses: 'clipboard.read',
      label: 'Get clipboard',
      description: 'Reads the text on the clipboard.',
      requiredPermissions: ['automations:run'],
      needs: ['clipboard'],
      schema: z.object({}),
      outputs: [
        {
          key: 'text',
          label: 'Text',
          type: 'string',
          description: 'The text on the clipboard.',
        },
        {
          key: 'supported',
          label: 'Supported',
          type: 'boolean',
          description: 'Whether clipboard reads are supported.',
        },
      ],
      execute: async (_input, { clipboard, abortSignal }) => {
        const result = await clipboard.read(abortSignal);
        return {
          outcome: result.supported ? 'succeeded' : 'unsupported',
          summary: result.supported
            ? 'Clipboard read.'
            : 'Clipboard read is unsupported.',
          data: { text: result.text, supported: result.supported },
        };
      },
    }),
  ];
