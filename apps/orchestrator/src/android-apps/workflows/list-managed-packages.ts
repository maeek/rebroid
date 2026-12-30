import type {
  AndroidOperationLimits,
  AndroidPackageList,
  AndroidShellPort,
} from '../contracts/android-apps-automation.port';

/** Lists the packages of a managed device through its shell. */
export const listManagedPackages = async (
  shell: AndroidShellPort,
  { includeSystem }: { includeSystem: boolean },
  limits: AndroidOperationLimits,
): Promise<AndroidPackageList> => {
  const scope = includeSystem ? '' : ' -3';
  let result = await shell.run(`pm list packages${scope}`, limits);
  if (result.exitCode !== 0)
    result = await shell.run(`cmd package list packages${scope}`, limits);
  const { exitCode, stdout, stderr } = result;
  if (exitCode !== 0)
    return { packages: null, exitCode, reason: stderr || stdout || null };
  return {
    packages: stdout
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^package:/, ''))
      .filter(Boolean),
  };
};
