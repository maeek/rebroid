import { checkDevicePackage } from '@rebroid/core/android/device-packages';
import type { RunOnDevice } from '@rebroid/core/android/device-command';
import type { AndroidPackageLaunch } from '../contracts/android-apps-automation.port';

const joinOutput = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');

/** Opens a package on a managed device through its shell. */
export const launchManagedPackage = async (
  run: RunOnDevice,
  packageName: string,
): Promise<AndroidPackageLaunch> => {
  const { installed, reason } = await checkDevicePackage(run, packageName);
  if (!installed) return { installed, launched: false, reason };

  let result = await run(
    `monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`,
  );
  if (result.exitCode !== 0 && packageName === 'com.android.settings')
    result = await run(
      'cmd activity start-activity -a android.settings.SETTINGS',
    );
  const { exitCode } = result;
  const launched = exitCode === 0;
  return {
    installed,
    launched,
    exitCode,
    reason: launched
      ? null
      : joinOutput(result.stdout, result.stderr) || 'Launcher activity failed.',
  };
};
