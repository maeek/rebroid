import type { RunOnDevice } from "./device-command";

/** `am` prints nothing when it stopped an app. `pm` can fail with exit code 0, so only its word counts. */
const changes = {
  stop: { command: "am force-stop", confirms: false },
  clearData: { command: "pm clear", confirms: true },
  uninstall: { command: "pm uninstall", confirms: true },
} as const;

export type DevicePackageChangeKind = keyof typeof changes;
export const devicePackageChanges = Object.keys(
  changes,
) as DevicePackageChangeKind[];

export interface DevicePackageChange {
  installed: boolean;
  /** Android confirmed the change. */
  done: boolean;
  /** Why it was not done. */
  reason: string | null;
}

/** Null when Android could not list them, with what it said. */
export type DevicePackageList =
  | { packages: string[] }
  | { packages: null; exitCode: number; reason: string | null };

const packageNames = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^package:/, ""))
    .filter(Boolean);

export const checkDevicePackage = async (
  run: RunOnDevice,
  packageName: string,
) => {
  const path = await run(`pm path ${packageName}`);
  if (path.exitCode === 0 && path.stdout.trim())
    return { installed: true, reason: null };

  for (const command of [
    `pm list packages ${packageName}`,
    `cmd package list packages ${packageName}`,
  ]) {
    const list = await run(command);
    if (list.exitCode === 0 && packageNames(list.stdout).includes(packageName))
      return { installed: true, reason: null };
  }
  return {
    installed: false,
    reason: (path.stderr || path.stdout).trim() || "Package not found.",
  };
};

/** Lists the packages of a device through its shell. */
export const listDevicePackages = async (
  run: RunOnDevice,
  { includeSystem }: { includeSystem: boolean },
): Promise<DevicePackageList> => {
  const scope = includeSystem ? "" : " -3";
  let result = await run(`pm list packages${scope}`);
  if (result.exitCode !== 0)
    result = await run(`cmd package list packages${scope}`);
  const { exitCode, stdout, stderr } = result;
  if (exitCode !== 0)
    return { packages: null, exitCode, reason: stderr || stdout || null };
  return { packages: packageNames(stdout) };
};

/** Changes an installed package through the shell of a device. */
export const changeDevicePackage = async (
  run: RunOnDevice,
  change: DevicePackageChangeKind,
  packageName: string,
): Promise<DevicePackageChange> => {
  const { installed, reason } = await checkDevicePackage(run, packageName);
  if (!installed) return { installed, done: false, reason };
  const { command, confirms } = changes[change];
  const { exitCode, stdout, stderr } = await run(`${command} ${packageName}`);
  const done = exitCode === 0 && (!confirms || /^Success\b/m.test(stdout));
  return {
    installed,
    done,
    reason: done
      ? null
      : (stderr.trim() || stdout.trim()).slice(0, 500) || null,
  };
};

/** Android names the reason in capitals, such as INSTALL_FAILED_NO_MATCHING_ABIS. */
export const installRefusalReason = (output: string) =>
  /\b(INSTALL_[A-Z_]+)\b/.exec(output)?.[1] ?? null;
