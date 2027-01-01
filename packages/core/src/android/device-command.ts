/** Runs one command line in the shell of an Android device. */
export type RunOnDevice = (
  command: string,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

export const androidPackageNamePattern =
  /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;

/** One argument of a command line, whatever it holds. */
export const quoteDeviceArgument = (value: string) =>
  `'${value.replaceAll("'", "'\\''")}'`;

/** What a person may write as one shell command, and how long it may run. */
export const deviceShellCommandMaxLength = 4_000;
export const deviceShellCommandMaxMs = 120_000;
