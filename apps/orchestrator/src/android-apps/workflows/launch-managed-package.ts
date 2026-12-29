import type {
  AndroidOperationLimits,
  AndroidPackageLaunch,
  AndroidShellPort,
} from '../contracts/android-apps-automation.port';

const joinOutput = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');

export const checkPackageInstalled = async (
  shell: AndroidShellPort,
  packageName: string,
  limits: AndroidOperationLimits,
) => {
  const pathResult = await shell.run(`pm path ${packageName}`, limits);
  if (pathResult.exitCode === 0 && pathResult.stdout.trim())
    return { installed: true, reason: null };

  for (const command of [
    `pm list packages ${packageName}`,
    `cmd package list packages ${packageName}`,
  ]) {
    const listResult = await shell.run(command, limits);
    if (
      listResult.exitCode === 0 &&
      listResult.stdout
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^package:/, ''))
        .includes(packageName)
    )
      return { installed: true, reason: null };
  }
  return {
    installed: false,
    reason:
      (pathResult.stderr || pathResult.stdout).trim() || 'Package not found.',
  };
};

/** Opens a package on a managed device through its shell. */
export const launchManagedPackage = async (
  shell: AndroidShellPort,
  packageName: string,
  limits: AndroidOperationLimits,
): Promise<AndroidPackageLaunch> => {
  const { installed, reason } = await checkPackageInstalled(
    shell,
    packageName,
    limits,
  );
  if (!installed) return { installed, launched: false, reason };

  let result = await shell.run(
    `monkey -p ${packageName} -c android.intent.category.LAUNCHER 1`,
    limits,
  );
  if (result.exitCode !== 0 && packageName === 'com.android.settings')
    result = await shell.run(
      'cmd activity start-activity -a android.settings.SETTINGS',
      limits,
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
