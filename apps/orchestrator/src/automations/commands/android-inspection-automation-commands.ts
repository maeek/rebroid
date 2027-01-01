import {
  hasCompleteUiHierarchy,
  visibleUiNodes,
} from '@rebroid/core/android/ui-text';
import { readImageSize } from '../../common/image-data-url';
import {
  emptyInputSchema,
  readLogSchema,
} from './android-automation-command-schemas';
import { AutomationCommandFailure } from './automation-command-failure';
import {
  type AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

const maxElements = 300;
const maxLabelLength = 500;

type ScreenSize = { width: number; height: number };
type UiNode =
  ReturnType<typeof visibleUiNodes> extends Iterable<infer Node> ? Node : never;

const share = (pixels: number, size: number) =>
  Math.round((Math.min(pixels, size) / size) * 10_000) / 10_000;

/** One element of the screen. What is usual is left out, because a screen can have hundreds. */
const describeElement = (node: UiNode, { width, height }: ScreenSize) => {
  const left = share(node.bounds.left, width);
  const top = share(node.bounds.top, height);
  const right = share(node.bounds.right, width);
  const bottom = share(node.bounds.bottom, height);
  if (right <= left || bottom <= top) return undefined;
  const label = (value?: string) =>
    value?.trim().slice(0, maxLabelLength) || undefined;
  const text = node.password ? undefined : label(node.text);
  const description = label(node.description);
  const does =
    node.clickable ||
    node.checkable ||
    node.focused ||
    node.scrollable ||
    node.password;
  // Layouts hold other elements and say nothing themselves.
  if (!text && !description && !does) return undefined;
  const resourceId = label(node.resourceId);
  const className = label(node.className);
  const round = (value: number) => Math.round(value * 10_000) / 10_000;
  return {
    ...(text && { text }),
    ...(description && { description }),
    ...(resourceId && { resourceId }),
    ...(className && { className }),
    x: round((left + right) / 2),
    y: round((top + bottom) / 2),
    width: round(right - left),
    height: round(bottom - top),
    clickable: node.clickable,
    enabled: node.enabled,
    ...(node.checkable && { checked: node.checked }),
    ...(node.focused && { focused: true }),
    ...(node.scrollable && { scrollable: true }),
    ...(node.password && { password: true }),
  };
};

/** Steps that read what Android knows and change nothing. */
export const createAndroidInspectionAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'screen.readUi',
      label: 'Read screen elements',
      description:
        'Lists the elements of the Android screen with their text and position, without OCR or an AI model. Apps that draw their own content, such as games, show few or none. The text of password fields is left out.',
      requiredPermissions: ['automations:run'],
      needs: ['ui-elements'],
      schema: emptyInputSchema,
      outputs: [
        {
          key: 'elements',
          label: 'Elements',
          type: 'array',
          description:
            'Each element with its `text`, `description`, `resourceId` and `className` where it has them, the middle of it as `x` and `y` and its `width` and `height`, from 0 to 1 of the screen, and whether it is `clickable` and `enabled`. `checked` is there for what can be checked, and `focused`, `scrollable` and `password` only when true.',
        },
        {
          key: 'elementCount',
          label: 'Element count',
          type: 'number',
          description: 'How many elements the screen has, also those left out.',
        },
        {
          key: 'truncated',
          label: 'Truncated',
          type: 'boolean',
          description: `Whether elements after the first ${maxElements} were left out.`,
        },
      ],
      execute: async (_input, { screen, abortSignal }) => {
        if (!screen.readUi)
          throw new AutomationCommandFailure(
            'This machine does not say what is on its screen.',
            'unsupported',
          );
        // The tree has pixels of the screen and not its size. Both are read together to show the same moment.
        const [picture, tree] = await Promise.allSettled([
          screen.capture(abortSignal),
          screen.readUi(abortSignal),
        ]);
        abortSignal?.throwIfAborted();
        if (picture.status === 'rejected') throw picture.reason;
        if (tree.status === 'rejected') throw tree.reason;
        const { status, xml } = tree.value;
        const size = await readImageSize(picture.value.dataUrl);
        if (
          status !== 'available' ||
          !xml ||
          !hasCompleteUiHierarchy(xml) ||
          !size
        )
          throw new AutomationCommandFailure(
            'Android could not list the elements of the screen. This happens while the screen moves, such as during a video.',
            'failed',
          );
        const elements = Array.from(visibleUiNodes(xml), (node) =>
          describeElement(node, size),
        ).filter((element) => element !== undefined);
        const shown = elements.slice(0, maxElements);
        const truncated = elements.length > shown.length;
        return {
          summary: truncated
            ? `Read the first ${shown.length} of ${elements.length} elements.`
            : `Read ${shown.length} element(s) of the screen.`,
          data: { elements: shown, elementCount: elements.length, truncated },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.readLog',
      label: 'Read Android log',
      description:
        'Reads the newest lines of the Android log (logcat), of one app or of the whole device. The log of an app also has its crashes and the lines of its processes that have ended. The lines are saved in the run.',
      requiredPermissions: ['automations:run'],
      needs: ['device-log'],
      schema: readLogSchema,
      outputs: [
        {
          key: 'log',
          label: 'Log',
          type: 'string',
          description:
            'The lines, the newest last, each with its time, user ID, process ID, thread ID, level and tag. Older lines are left out when they are longer than 256 KiB together.',
        },
        {
          key: 'lineCount',
          label: 'Number of lines',
          type: 'number',
          description: 'How many lines were read.',
        },
      ],
      execute: async (
        { timeoutMs, ...request },
        { deviceLog, abortSignal: signal, deadline },
      ) => {
        const { log, lineCount, packageFound, reason } = await deviceLog.read(
          request,
          { timeoutMs, signal, deadline },
        );
        if (log === null)
          throw new AutomationCommandFailure(
            `Android could not read its log${reason ? `: ${reason}` : '.'}`,
            'failed',
          );
        const read = lineCount
          ? `Read ${lineCount} line(s) of the Android log.`
          : 'The Android log has no matching lines.';
        return {
          summary:
            packageFound === false
              ? `${read} ${request.packageName} was not found among the installed apps, so only lines that name it were read.`
              : read,
          data: { log, lineCount },
        };
      },
    }),
  ];
