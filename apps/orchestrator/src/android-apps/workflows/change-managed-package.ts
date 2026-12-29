import type {
  AndroidOperationLimits,
  AndroidPackageChange,
  AndroidShellPort,
} from '../contracts/android-apps-automation.port';
import { checkPackageInstalled } from './launch-managed-package';

/** `am` prints nothing when it stopped an app. `pm` can fail with exit code 0, so only its word counts. */
const changes = {
  stop: { command: 'am force-stop', confirms: false },
  clearData: { command: 'pm clear', confirms: true },
  uninstall: { command: 'pm uninstall', confirms: true },
} as const;

/** Changes an installed package through the shell of a managed device. */
export const changeManagedPackage = async (
  shell: AndroidShellPort,
  change: keyof typeof changes,
  packageName: string,
  limits: AndroidOperationLimits,
): Promise<AndroidPackageChange> => {
  const { installed, reason } = await checkPackageInstalled(
    shell,
    packageName,
    limits,
  );
  if (!installed) return { installed, done: false, reason };
  const { command, confirms } = changes[change];
  const { exitCode, stdout, stderr } = await shell.run(
    `${command} ${packageName}`,
    limits,
  );
  const done = exitCode === 0 && (!confirms || /^Success\b/m.test(stdout));
  return {
    installed,
    done,
    reason: done
      ? null
      : (stderr.trim() || stdout.trim()).slice(0, 500) || null,
  };
};
