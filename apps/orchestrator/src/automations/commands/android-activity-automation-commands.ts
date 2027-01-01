import type { DeviceActivityStart } from '@rebroid/core/android/device-activity';
import {
  launchActivitySchema,
  openLinkSchema,
} from './android-automation-command-schemas';
import {
  type AutomationCommandDefinition,
  type AutomationCommandResult,
  defineAutomationCommand,
} from './automation-command.types';

const reasonOutput = {
  key: 'reason',
  label: 'Reason',
  type: 'string',
  description: 'What Android said when it did not do it.',
} as const;

const result = (
  { started, reason }: DeviceActivityStart,
  key: 'opened' | 'launched',
  done: string,
  refused: string,
): AutomationCommandResult => ({
  summary: started ? done : `${refused}${reason ? `: ${reason}` : '.'}`,
  outcome: started ? 'succeeded' : 'failed',
  data: { [key]: started, reason },
});

/** Steps that open one page of an app instead of its first screen. */
export const createAndroidActivityAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'android.openLink',
      label: 'Open link',
      description:
        'Opens a web address or a deep link, in the app that Android chooses or in a given one. The step fails if no app can open it. Links to files, scripts and intents are refused.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: openLinkSchema,
      outputs: [
        {
          key: 'opened',
          label: 'Opened',
          type: 'boolean',
          description: 'Whether Android handed the link to an app.',
        },
        reasonOutput,
      ],
      execute: async (
        { url, packageName, timeoutMs },
        { android, abortSignal: signal, deadline },
      ) =>
        result(
          await android.startActivity(
            { kind: 'link', url, packageName },
            { timeoutMs, signal, deadline },
          ),
          'opened',
          'Opened the link.',
          `Android could not open the link${packageName ? ` in ${packageName}` : ''}`,
        ),
    }),
    defineAutomationCommand({
      uses: 'android.launchActivity',
      label: 'Launch activity',
      description:
        'Starts one activity of an installed app by the name of its class. The step fails if Android refuses it. A connected phone starts only activities that the app opened to others.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: launchActivitySchema,
      outputs: [
        {
          key: 'launched',
          label: 'Launched',
          type: 'boolean',
          description: 'Whether Android started the activity.',
        },
        reasonOutput,
      ],
      execute: async (
        { packageName, activity, extras, timeoutMs },
        { android, abortSignal: signal, deadline },
      ) =>
        result(
          await android.startActivity(
            { kind: 'activity', packageName, activity, extras },
            { timeoutMs, signal, deadline },
          ),
          'launched',
          `Launched ${activity} of ${packageName}.`,
          `Android could not launch ${activity} of ${packageName}`,
        ),
    }),
  ];
