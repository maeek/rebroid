import { Inject, Injectable } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  AUTOMATION_OCR,
  type AutomationOcrPort,
} from '../vision/automation-ocr.port';
import {
  findScreenText,
  screenLines,
  type FoundScreenText,
} from '../vision/screen-text';
import { normalizedPointToPixels } from '../vision/vision-geometry';
import { AutomationCommandFailure } from './automation-command-failure';
import {
  type AutomationCommandContext,
  type AutomationCommandDefinition,
  type AutomationCommandResult,
  defineAutomationCommand,
} from './automation-command.types';
import type { PortsFor } from './target-ports';

const textSchema = z.object({
  text: z.string().trim().min(1).max(500).describe('The text to look for.'),
  match: z
    .enum(['contains', 'exact'])
    .default('contains')
    .describe(
      'exact: the text is a whole line on the screen. Upper and lower case count as the same.',
    ),
});

const waitSchema = textSchema.extend({
  timeoutMs: z
    .int()
    .min(1_000)
    .max(600_000)
    .default(30_000)
    .describe('How long to look before the step times out.'),
  intervalMs: z
    .int()
    .min(500)
    .max(60_000)
    .default(1_000)
    .describe('How long to wait between two looks.'),
});

const outputs = [
  {
    key: 'x',
    label: 'X',
    type: 'number',
    description: 'Where the text is, from 0 at the left to 1 at the right.',
  },
  {
    key: 'y',
    label: 'Y',
    type: 'number',
    description: 'Where the text is, from 0 at the top to 1 at the bottom.',
  },
  {
    key: 'line',
    label: 'Line',
    type: 'string',
    description: 'The whole line that the text was read in.',
  },
  {
    key: 'matches',
    label: 'Matches',
    type: 'number',
    description:
      'How many lines have the text. The step takes the one nearest to the top.',
  },
] as const;

type TextInput = z.output<typeof textSchema>;
type ScreenContext = AutomationCommandContext & PortsFor<'screen'>;

/**
 * Steps that read text from the picture of a screen, without an AI model. They
 * work on every machine that has a screen.
 */
@Injectable()
export class ScreenTextAutomationCommandsService {
  constructor(
    @Inject(AUTOMATION_OCR) private readonly ocr: AutomationOcrPort,
  ) {}

  list(): AutomationCommandDefinition[] {
    return [
      defineAutomationCommand({
        uses: 'screen.findText',
        label: 'Find text in picture',
        description:
          'Reads the text in a picture of the screen, without an AI model, and tells where a text is. The step does not fail when the text is not there: its outcome is then not_found.',
        requiredPermissions: ['automations:run'],
        feature: 'feature.ocr',
        needs: ['screen'],
        schema: textSchema,
        outputs: [...outputs],
        execute: async (input, context) => {
          const found = await this.look(input, context, context.abortSignal);
          return found.length
            ? foundResult(`Found "${input.text}".`, found)
            : {
                summary: `"${input.text}" is not on the screen.`,
                outcome: 'not_found',
                data: { matches: 0 },
              };
        },
      }),
      defineAutomationCommand({
        uses: 'screen.readText',
        label: 'Read all text in picture',
        description:
          'Reads all text in a picture of the screen, without an AI model, line by line from top to bottom, with where each line is.',
        requiredPermissions: ['automations:run'],
        feature: 'feature.ocr',
        needs: ['screen'],
        schema: z.object({}),
        outputs: [
          {
            key: 'text',
            label: 'Text',
            type: 'string',
            description: 'The lines from top to bottom.',
          },
          {
            key: 'lineCount',
            label: 'Line count',
            type: 'number',
            description: 'How many lines were read.',
          },
          {
            key: 'lines',
            label: 'Lines',
            type: 'array',
            description:
              'Each line with its `text` and where its middle is: `x` and `y` from 0 at the left and top to 1 at the right and bottom.',
          },
        ],
        execute: async (_input, context) => {
          const lines = screenLines(
            await this.recognize(context, context.abortSignal),
          );
          return {
            summary: lines.length
              ? `Read ${lines.length} lines of text.`
              : 'There is no text on the screen.',
            data: {
              text: lines.map(({ text }) => text).join('\n'),
              lineCount: lines.length,
              lines,
            },
          };
        },
      }),
      defineAutomationCommand({
        uses: 'screen.waitForText',
        label: 'Wait for text in picture',
        description:
          'Reads the text in pictures of the screen, without an AI model, until a text is there.',
        requiredPermissions: ['automations:run'],
        feature: 'feature.ocr',
        needs: ['screen'],
        schema: waitSchema,
        outputs: [...outputs],
        execute: async (input, context) =>
          foundResult(
            `"${input.text}" is on the screen.`,
            await this.waitFor(input, context),
          ),
      }),
      defineAutomationCommand({
        uses: 'screen.tapText',
        label: 'Click text in picture',
        description:
          'Reads the text in pictures of the screen, without an AI model, until a text is there, then taps or clicks it.',
        requiredPermissions: ['automations:run'],
        feature: 'feature.ocr',
        needs: ['screen', 'pointer'],
        schema: waitSchema,
        outputs: [...outputs],
        execute: async (input, context) => {
          const { pointer, abortSignal } = context;
          const found = await this.waitFor(input, context);
          const { x, y } = normalizedPointToPixels(
            found[0],
            await pointer.size(abortSignal),
          );
          await pointer.tap(x, y, abortSignal);
          return foundResult(`Clicked "${input.text}" at ${x}, ${y}.`, found);
        },
      }),
    ];
  }

  private async waitFor(
    input: z.output<typeof waitSchema>,
    context: ScreenContext,
  ) {
    const { text, timeoutMs, intervalMs } = input;
    const { abortSignal } = context;
    const expiry = AbortSignal.timeout(timeoutMs);
    const ends = abortSignal ? AbortSignal.any([abortSignal, expiry]) : expiry;
    try {
      for (;;) {
        const found = await this.look(input, context, ends);
        if (found.length) return found;
        await delay(intervalMs, undefined, { signal: ends });
      }
    } catch (error) {
      abortSignal?.throwIfAborted();
      if (!expiry.aborted) throw error;
      throw new AutomationCommandFailure(
        `Timed out waiting for the text "${text}" after ${timeoutMs}ms.`,
        'not_found',
        { timedOut: true },
      );
    }
  }

  private async look(
    { text, match }: TextInput,
    context: ScreenContext,
    signal?: AbortSignal,
  ) {
    return findScreenText(await this.recognize(context, signal), text, match);
  }

  private async recognize(
    { screen, recordOcrExchange, deadline }: ScreenContext,
    signal?: AbortSignal,
  ) {
    const picture = await screen.capture(signal);
    signal?.throwIfAborted();
    const { result, trace } = await this.ocr.recognize(
      picture,
      signal,
      deadline,
    );
    signal?.throwIfAborted();
    if (trace) recordOcrExchange?.(result, trace, picture);
    if (result.status === 'disabled')
      throw new AutomationCommandFailure(
        'Text recognition is turned off.',
        'unsupported',
      );
    if (result.status === 'failed')
      throw new AutomationCommandFailure(
        'The text on the screen could not be read.',
        'failed',
      );
    return result.detections;
  }
}

const foundResult = (
  summary: string,
  found: readonly FoundScreenText[],
): AutomationCommandResult => {
  const [{ x, y, line }] = found;
  return { summary, data: { x, y, line, matches: found.length } };
};
