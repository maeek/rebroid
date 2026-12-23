import {
  keyCombinationMaxLength,
  parseKeyCombination,
} from '@rebroid/core/automation/key-combination';
import { z } from 'zod';
import { normalizedPointToPixels } from '../vision/vision-geometry';
import { normalizedPointSchema } from './android-automation-command-schemas';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';
import { readDisplaySize } from './read-display-size';

const invalidCombination =
  'Write keys with a plus sign between them, such as Ctrl+Alt+Delete, Win or F5.';

/** Mouse and keyboard steps that only a desktop takes. */
export const createDesktopInputAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'mouse.click',
      label: 'Click',
      description:
        'Clicks a mouse button at a point of the screen, given from 0 to 1.',
      requiredPermissions: ['automations:run'],
      needs: ['pointer', 'desktop-input'],
      editor: { category: 'Mouse & keyboard' },
      schema: normalizedPointSchema.extend({
        button: z.enum(['left', 'middle', 'right']).default('left'),
        clicks: z
          .int()
          .min(1)
          .max(3)
          .default(1)
          .describe('2 is a double click.'),
      }),
      execute: async ({ button, clicks, ...point }, context) => {
        const { x, y } = normalizedPointToPixels(
          point,
          await readDisplaySize(context),
        );
        await context.desktopInput.click(
          { x, y, button, clicks },
          context.abortSignal,
        );
        return {
          summary: `Clicked the ${button} button ${clicks === 1 ? '' : `${clicks} times `}at ${x}, ${y}.`,
        };
      },
    }),
    defineAutomationCommand({
      uses: 'mouse.scroll',
      label: 'Scroll',
      description:
        'Turns the mouse wheel at a point of the screen, given from 0 to 1.',
      requiredPermissions: ['automations:run'],
      needs: ['pointer', 'desktop-input'],
      editor: { category: 'Mouse & keyboard' },
      schema: z.object({
        direction: z.enum(['up', 'down']).default('down'),
        notches: z
          .int()
          .min(1)
          .max(100)
          .default(3)
          .describe('How far to turn the wheel.'),
        x: z.number().min(0).max(1).default(0.5),
        y: z.number().min(0).max(1).default(0.5),
      }),
      execute: async ({ direction, notches, ...point }, context) => {
        const { x, y } = normalizedPointToPixels(
          point,
          await readDisplaySize(context),
        );
        await context.desktopInput.scroll(
          { x, y, direction, notches },
          context.abortSignal,
        );
        return { summary: `Scrolled ${direction} by ${notches}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'keyboard.press',
      label: 'Press keys',
      description:
        'Presses a key or a combination, such as Enter, Ctrl+S or Ctrl+Alt+Delete.',
      requiredPermissions: ['automations:run'],
      needs: ['desktop-input'],
      editor: { category: 'Mouse & keyboard' },
      schema: z.object({
        keys: z
          .string()
          .trim()
          .max(keyCombinationMaxLength)
          .refine(
            (keys) => parseKeyCombination(keys) !== undefined,
            invalidCombination,
          )
          .describe('Key names with a plus sign between them.'),
        times: z
          .int()
          .min(1)
          .max(100)
          .default(1)
          .describe('How often to press the last key.'),
      }),
      execute: async ({ keys, times }, { desktopInput, abortSignal }) => {
        const combination = parseKeyCombination(keys);
        if (!combination) throw new Error(invalidCombination);
        await desktopInput.press(combination, times, abortSignal);
        return {
          summary: `Pressed ${keys}${times === 1 ? '' : ` ${times} times`}.`,
        };
      },
    }),
  ];
