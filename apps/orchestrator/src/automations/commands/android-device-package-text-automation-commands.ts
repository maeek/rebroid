import { z } from 'zod';
import { AutomationCommandFailure } from './automation-command-failure';
import {
  listPackagesSchema,
  openSystemSettingsSchema,
  packageNameSchema,
  textWaitSchema,
} from './android-automation-command-schemas';
import {
  AutomationCommandContext,
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';
import type { PortsFor } from './target-ports';

export const createAndroidDevicePackageTextAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'android.listPackages',
      label: 'List packages',
      description:
        'Lists installed Android packages, optionally filtered by package-name text.',
      requiredPermissions: ['automations:run'],
      needs: ['android-system', 'shell'],
      schema: listPackagesSchema,
      outputs: [
        {
          key: 'packages',
          label: 'Packages',
          type: 'array',
          description: 'Matching Android package names.',
        },
        {
          key: 'total',
          label: 'Total',
          type: 'number',
          description: 'Total matching packages before maxResults truncation.',
        },
        {
          key: 'truncated',
          label: 'Truncated',
          type: 'boolean',
          description: 'Whether more matching packages were omitted.',
        },
      ],
      execute: async (
        { includeSystem, maxResults, query, timeoutMs },
        { shell, abortSignal: signal, deadline },
      ) => {
        const limits = { timeoutMs, signal, deadline };
        const scope = includeSystem ? '' : ' -3';
        let result = await shell.run(`pm list packages${scope}`, limits);
        if (result.exitCode !== 0) {
          result = await shell.run(`cmd package list packages${scope}`, limits);
        }
        if (result.exitCode !== 0) {
          return {
            outcome: 'failed',
            summary: `Package list unavailable: ${result.stderr || result.stdout || `exit ${result.exitCode}`}`,
            data: {
              packages: [],
              total: 0,
              truncated: false,
              includeSystem,
              query,
              exitCode: result.exitCode,
            },
          };
        }
        const normalizedQuery = query.trim().toLowerCase();
        const packages = result.stdout
          .split(/\r?\n/)
          .map((line) => line.trim().replace(/^package:/, ''))
          .filter(Boolean)
          .filter((packageName) =>
            normalizedQuery
              ? packageName.toLowerCase().includes(normalizedQuery)
              : true,
          )
          .sort((left, right) => left.localeCompare(right));
        const visiblePackages = packages.slice(0, maxResults);
        return {
          summary: `Found ${packages.length} package(s)${query ? ` matching "${query}"` : ''}.`,
          outcome: packages.length ? 'succeeded' : 'not_found',
          data: {
            packages: visiblePackages,
            total: packages.length,
            truncated: packages.length > visiblePackages.length,
            includeSystem,
            query,
          },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.openSystemSettings',
      label: 'Open Android Settings',
      description:
        'Opens the Android system Settings main screen using typed, internally managed Android intent routes.',
      requiredPermissions: ['automations:run-adb-shell'],
      needs: ['android-system', 'shell'],
      schema: openSystemSettingsSchema,
      outputs: [
        {
          key: 'opened',
          label: 'Opened',
          type: 'boolean',
          description: 'Whether Android accepted a Settings launch route.',
        },
        {
          key: 'attempts',
          label: 'Attempts',
          type: 'array',
          description: 'Sanitized Settings launch routes attempted.',
        },
      ],
      execute: async ({ timeoutMs }, { shell, abortSignal, deadline }) => {
        const attempts = [];
        for (const command of [
          'monkey -p com.android.settings -c android.intent.category.LAUNCHER 1',
          'cmd activity start-activity -a android.settings.SETTINGS',
          'am start -a android.settings.SETTINGS',
        ]) {
          const result = await shell.run(command, {
            timeoutMs,
            signal: abortSignal,
            deadline,
          });
          attempts.push({
            command,
            exitCode: result.exitCode,
            output: compactShellOutput(result.stdout, result.stderr),
          });
          if (result.exitCode === 0) {
            return {
              summary: 'Opened Android Settings.',
              data: { opened: true, screen: 'main', attempts },
            };
          }
        }
        return {
          summary: 'Android Settings could not be opened by typed routes.',
          outcome: 'failed',
          data: {
            opened: false,
            screen: 'main',
            attempts,
            failureCategory: 'not_found',
            recoveryHint:
              'Use package discovery, quick settings, visible UI navigation, or ask the user for the available settings surface.',
          },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.launchPackage',
      label: 'Launch package',
      description:
        'Launches an installed Android package. Enable requireSuccess to fail the step if Android cannot launch it.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: packageNameSchema,
      outputs: [
        {
          key: 'installed',
          label: 'Installed',
          type: 'boolean',
          description: 'Whether the package exists on the Android device.',
        },
        {
          key: 'launched',
          label: 'Launched',
          type: 'boolean',
          description: 'Whether Android accepted the launch request.',
        },
        {
          key: 'reason',
          label: 'Reason',
          type: 'string',
          description: 'Failure reason when the package could not be launched.',
        },
      ],
      execute: async (
        { packageName, timeoutMs, requireSuccess },
        { android, abortSignal, deadline },
      ) => {
        const { installed, launched, reason, exitCode } =
          await android.launchPackage(packageName, {
            timeoutMs,
            signal: abortSignal,
            deadline,
          });
        const exit = exitCode === undefined ? '' : ` (exit code ${exitCode})`;
        if (!launched && requireSuccess)
          throw new Error(
            installed
              ? `Android could not launch package ${packageName}${exit}.`
              : `Package ${packageName} is not installed.`,
          );
        const refusal = installed
          ? `Package ${packageName} could not be launched.`
          : `Package ${packageName} is not installed. Ask the user to install it or choose another route.`;
        return {
          summary: launched ? `Launched ${packageName}.` : refusal,
          outcome: launched ? 'succeeded' : 'failed',
          data: {
            packageName,
            installed,
            launched,
            ...(exitCode !== undefined && { exitCode }),
            reason,
          },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.waitForText',
      label: 'Wait for text',
      description: 'Waits for a visible, tappable Android label.',
      requiredPermissions: ['automations:run'],
      needs: ['android-ui'],
      schema: textWaitSchema,
      execute: async (input, context) => {
        await runTextOperation('wait', input, context);
        return { summary: `Found text "${input.text}".` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.tapText',
      label: 'Tap text',
      description: 'Finds visible UI text and taps its bounds center.',
      requiredPermissions: ['automations:run'],
      needs: ['android-ui'],
      schema: textWaitSchema,
      outputs: [
        {
          key: 'x',
          label: 'X coordinate',
          type: 'number',
          description: 'Tapped horizontal coordinate.',
        },
        {
          key: 'y',
          label: 'Y coordinate',
          type: 'number',
          description: 'Tapped vertical coordinate.',
        },
      ],
      execute: async (input, context) => {
        const { x, y } = await runTextOperation('tap', input, context);
        return { summary: `Tapped text "${input.text}".`, data: { x, y } };
      },
    }),
  ];

async function runTextOperation(
  operation: 'wait' | 'tap',
  input: z.output<typeof textWaitSchema>,
  { androidUi, abortSignal }: AutomationCommandContext & PortsFor<'android-ui'>,
) {
  const { text, timeoutMs } = input;
  const timeoutMessage =
    operation === 'tap'
      ? `Could not confirm a tap on "${text}" within ${timeoutMs}ms.`
      : `Timed out waiting for tappable text "${text}" after ${timeoutMs}ms.`;
  try {
    const result = await androidUi.findText(
      { ...input, operation },
      abortSignal,
    );
    switch (result.status) {
      case 'found':
        return result;
      case 'not_found':
        throw new AutomationCommandFailure(
          operation === 'wait'
            ? timeoutMessage
            : `Tappable text "${text}" was not found within ${timeoutMs}ms.`,
          'not_found',
        );
      case 'hierarchy_unavailable':
        throw new AutomationCommandFailure(
          `Android UI hierarchy was unavailable while looking for "${text}".`,
          'uncertain',
        );
      case 'tap_outcome_unknown':
        throw new AutomationCommandFailure(
          `Could not confirm whether Android tapped "${text}".`,
          'uncertain',
        );
    }
  } catch (error) {
    abortSignal?.throwIfAborted();
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AutomationCommandFailure(timeoutMessage, 'uncertain', {
        cause: error,
      });
    }
    throw error;
  }
}

const compactShellOutput = (stdout: string, stderr: string) => {
  const output = [stdout, stderr]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');
  if (!output) return '';
  if (looksLikeShellHelp(output)) return 'Android command help text.';
  return output.length > 300 ? `${output.slice(0, 300)}...` : output;
};

const looksLikeShellHelp = (text: string) => {
  const normalized = text.toLowerCase();
  return (
    /\busage:\s/.test(normalized) ||
    /\bcommands:\s/.test(normalized) ||
    normalized.includes('print this help text') ||
    normalized.includes('no service specified; use -l to list')
  );
};
