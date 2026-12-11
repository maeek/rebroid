import type { AdbCommandResult } from "./adb-command-runner";

/** The shell surface that device-level ADB helpers run through. */
export interface AdbShell {
  shell(
    udid: string,
    args: string[],
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<AdbCommandResult>;
  shellResult(
    udid: string,
    args: string[],
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<AdbCommandResult>;
}

export const emptyAdbResult = (): AdbCommandResult => ({
  stdout: "",
  stderr: "",
  exitCode: 0,
});
