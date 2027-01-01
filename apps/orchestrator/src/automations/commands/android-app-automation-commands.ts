import type { DevicePackageChange } from '@rebroid/core/android/device-packages';
import type { AndroidAppsPort } from '../../android-apps/contracts/android-apps-automation.port';
import {
  installApkSchema,
  packageChangeSchema,
} from './android-automation-command-schemas';
import {
  type AutomationCommandDefinition,
  type AutomationCommandResult,
  defineAutomationCommand,
} from './automation-command.types';

const installedOutput = {
  key: 'installed',
  label: 'Installed',
  type: 'boolean',
  description: 'Whether the app was installed before this step.',
} as const;

const missing = (packageName: string): AutomationCommandResult => ({
  summary: `Package ${packageName} is not installed.`,
  outcome: 'failed',
  data: { packageName, installed: false },
});

/** One change of an installed app. Without the app, `whenMissing` decides how the step ends. */
const packageChange = (
  command: {
    uses: string;
    label: string;
    description: string;
    losesData?: true;
  },
  change: (
    apps: AndroidAppsPort,
    ...input: Parameters<AndroidAppsPort['stop']>
  ) => Promise<DevicePackageChange>,
  { done, refused }: { done: string; refused: string },
  whenMissing: Pick<AutomationCommandResult, 'outcome'> = {},
) =>
  defineAutomationCommand({
    ...command,
    requiredPermissions: ['automations:run'],
    needs: ['android-apps'],
    schema: packageChangeSchema,
    outputs: [installedOutput],
    execute: async (
      { packageName, timeoutMs },
      { androidApps, abortSignal: signal, deadline },
    ) => {
      const result = await change(androidApps, packageName, {
        timeoutMs,
        signal,
        deadline,
      });
      if (!result.installed) return { ...missing(packageName), ...whenMissing };
      const data = { packageName, installed: true };
      if (result.done) return { summary: `${done} ${packageName}.`, data };
      return {
        summary: `Android did not ${refused} ${packageName}${result.reason ? `: ${result.reason}` : '.'}`,
        outcome: 'failed',
        data,
      };
    },
  });

/** Steps that change the apps on a device. */
export const createAndroidAppAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'android.installApk',
      label: 'Install APK',
      description:
        "Installs an app from the APK library of the device's owner, or updates it. The app that the device was set up with stays. On a connected phone the app asks for its permissions itself, and the phone can ask to confirm the installation.",
      requiredPermissions: ['automations:run', 'applications:update-apk'],
      needs: ['android-install'],
      schema: installApkSchema,
      outputs: [
        {
          key: 'packageName',
          label: 'Package name',
          type: 'string',
          description:
            'The package of the installed app. Empty when the APK does not say it.',
        },
      ],
      execute: async (
        { apkId, newestOf = '', timeoutMs },
        { androidApps, abortSignal: signal, deadline },
      ) => {
        const installed = await androidApps.install(
          apkId === undefined ? { newestOf } : { id: apkId },
          { timeoutMs, signal, deadline },
        );
        const { packageName, fileName } = installed;
        return {
          summary: `Installed ${fileName}.`,
          data: { apkId: installed.apkId, packageName: packageName ?? '' },
        };
      },
    }),
    packageChange(
      {
        uses: 'android.stopPackage',
        label: 'Stop app',
        description:
          'Ends an app and its background work. The step fails if the app is not installed.',
      },
      (apps, ...input) => apps.stop(...input),
      { done: 'Stopped', refused: 'stop' },
    ),
    packageChange(
      {
        uses: 'android.clearPackageData',
        label: 'Clear app data',
        losesData: true,
        description:
          'Deletes everything an app saved on the device, such as its sign-in and settings, and ends it. The step fails if the app is not installed.',
      },
      (apps, ...input) => apps.clearData(...input),
      { done: 'Cleared the data of', refused: 'clear the data of' },
    ),
    packageChange(
      {
        uses: 'android.uninstallPackage',
        label: 'Uninstall app',
        losesData: true,
        description:
          'Removes an app and its data from the device. The step does not fail if the app is not installed: its outcome is then not_found.',
      },
      (apps, ...input) => apps.uninstall(...input),
      { done: 'Uninstalled', refused: 'uninstall' },
      { outcome: 'not_found' },
    ),
  ];
