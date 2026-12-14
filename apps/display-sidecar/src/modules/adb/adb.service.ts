import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ScreenOrientation } from "@rebroid/core/android/screen-orientation";
import { type ViewerCommand } from "@rebroid/core/android/viewer-control";

import {
  AdbCommandRunner,
  type AdbChildProcess,
  type AdbCommandResult,
} from "./adb-command-runner";
import { inputAndroidText } from "./adb-focused-text-input";
import {
  keyboardCommand,
  quoteAdbShellArgument,
  touchCommand,
} from "./adb-input";
import {
  androidKeyCode,
  getDisplaySize,
  rotateDisplayTo,
  swipeArgs,
  viewerAction,
} from "./adb-device-controls";
import { emptyAdbResult, type AdbShell } from "./adb-shell";
import { dumpUiHierarchy } from "./adb-ui-dump";
import type {
  KeyboardControlPayload,
  TouchControlPayload,
} from "../shared/display-control.types";
export type { AdbChildProcess } from "./adb-command-runner";

/** Records how long each named phase took, including phases that throw. */
function phaseTimer<Phase extends string>(
  timings: Record<Phase, number | null>,
) {
  const measure = async <T>(phase: Phase, run: () => Promise<T>) => {
    const phaseStartedAt = performance.now();
    try {
      return await run();
    } finally {
      timings[phase] = Math.round(performance.now() - phaseStartedAt);
    }
  };
  return { timings, measure };
}

@Injectable()
export class AdbService implements AdbShell {
  private readonly logger = new Logger(AdbService.name);

  constructor(private readonly runner: AdbCommandRunner) {}

  async connect(udid: string) {
    return this.adb(["connect", udid], 15_000);
  }

  async getState(udid: string, timeoutMs = 10_000) {
    return this.adb(["-s", udid, "get-state"], timeoutMs);
  }

  /** Reuses a connected transport and runs `adb connect` only when it is not. */
  async ensureConnected(udid: string) {
    const existing = await this.getState(udid, 1_000).catch(() => {
      // An unanswered probe falls through to reconnecting below.
      return undefined;
    });
    if (existing?.stdout.trim() === "device") return existing;
    await this.connect(udid);
    return this.requireConnectedState(udid, await this.getState(udid));
  }

  async ensureViewerConnected(udid: string) {
    const startedAt = performance.now();
    const { timings, measure } = phaseTimer({
      initialGetStateMs: null,
      connectMs: null,
      verificationGetStateMs: null,
    });

    let outcome: "reused" | "reconnected" | "failed" = "failed";
    try {
      // Bound the extra wait if the local ADB server does not answer promptly.
      const existing = await measure("initialGetStateMs", () =>
        this.getState(udid, 1_000),
      ).catch(() => {
        // An unanswered probe falls through to reconnecting below.
        return undefined;
      });
      if (existing?.stdout.trim() === "device") {
        outcome = "reused";
        return existing;
      }

      await measure("connectMs", () => this.connect(udid));
      const state = this.requireConnectedState(
        udid,
        await measure("verificationGetStateMs", () => this.getState(udid)),
      );
      outcome = "reconnected";
      return state;
    } finally {
      this.logger.log({
        event: "viewer_adb_connection",
        outcome,
        ...timings,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    }
  }

  private requireConnectedState(udid: string, state: AdbCommandResult) {
    if (state.stdout.trim() !== "device") {
      throw new InternalServerErrorException(
        `ADB transport ${udid} is ${state.stdout.trim() || "unknown"}.`,
      );
    }
    return state;
  }

  async logcat(
    udid: string,
    tail = 300,
    {
      timeoutMs = 20_000,
      ...options
    }: {
      timeoutMs?: number;
      signal?: AbortSignal;
      maxOutputBytes?: number;
    } = {},
  ) {
    return this.runner.text(
      ["-s", udid, "logcat", "-d", "-v", "threadtime", "-t", String(tail)],
      timeoutMs,
      options,
    );
  }

  async screencapPng(udid: string, timeoutMs = 8_000) {
    return this.adbBuffer(
      ["-s", udid, "exec-out", "screencap", "-p"],
      timeoutMs,
    );
  }

  async shell(
    udid: string,
    args: string[],
    timeoutMs = 15_000,
    signal?: AbortSignal,
  ) {
    return this.adb(["-s", udid, "shell", ...args], timeoutMs, { signal });
  }

  async shellResult(
    udid: string,
    args: string[],
    timeoutMs = 15_000,
    signal?: AbortSignal,
  ) {
    return this.adb(["-s", udid, "shell", ...args], timeoutMs, {
      rejectOnNonZero: false,
      signal,
    });
  }

  async pushFile(
    udid: string,
    source: string,
    target: string,
    timeoutMs = 30_000,
  ) {
    return this.adb(["-s", udid, "push", source, target], timeoutMs);
  }

  async pushFileContent(udid: string, target: string, contentBase64: string) {
    const directory = await mkdtemp(join(tmpdir(), "rebroid-adb-push-"));
    const source = join(directory, "content");
    try {
      await writeFile(source, Buffer.from(contentBase64, "base64"));
      return await this.pushFile(udid, source, target);
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(
        (error: unknown) =>
          this.logger.warn(
            `Could not remove ADB push staging directory: ${error instanceof Error ? error.message : String(error)}`,
          ),
      );
    }
  }

  async pullFileContent(udid: string, path: string) {
    const content = await this.adbBuffer(
      ["-s", udid, "shell", "-T", "cat", "--", quoteAdbShellArgument(path)],
      15_000,
    );
    return {
      path,
      contentBase64: content.toString("base64"),
      sizeBytes: content.byteLength,
    };
  }

  async deleteFile(udid: string, path: string) {
    return this.shell(
      udid,
      ["rm", "-f", "--", quoteAdbShellArgument(path)],
      10_000,
    );
  }

  async fileExists(udid: string, path: string) {
    const result = await this.shell(
      udid,
      [`[ -e ${quoteAdbShellArgument(path)} ] && echo yes || echo no`],
      5_000,
    );
    return result.stdout.trim() === "yes";
  }

  async listFiles(udid: string, path: string) {
    const result = await this.shell(
      udid,
      ["ls", "-1A", "--", quoteAdbShellArgument(path)],
      10_000,
    );
    return result.stdout
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  /**
   * Forwards a port that the adb server picks and holds, so no other session can take it between
   * allocation and the forward. Returns that port.
   */
  async forwardToAvailablePort(
    udid: string,
    remote: string,
    timeoutMs = 10_000,
  ) {
    const { stdout } = await this.adb(
      ["-s", udid, "forward", "tcp:0", remote],
      timeoutMs,
    );
    return this.forwardedPort(stdout);
  }

  protected forwardedPort(stdout: string) {
    const port = Number(stdout.trim().split("\n").at(-1));
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new Error("adb did not report the forwarded local port.");
    }
    return port;
  }

  async removeForward(udid: string, localPort: number, timeoutMs = 5_000) {
    return this.adb(
      ["-s", udid, "forward", "--remove", `tcp:${localPort}`],
      timeoutMs,
    );
  }

  async reverse(
    udid: string,
    remote: string,
    local: string,
    timeoutMs = 10_000,
  ) {
    return this.adb(["-s", udid, "reverse", remote, local], timeoutMs);
  }

  async removeReverse(udid: string, remote: string, timeoutMs = 5_000) {
    return this.adb(["-s", udid, "reverse", "--remove", remote], timeoutMs);
  }

  spawnAdb(args: string[]): AdbChildProcess {
    return this.runner.spawn(args);
  }

  async getClipboard(udid: string) {
    try {
      const result = await this.shell(udid, ["cmd", "clipboard", "get"], 5_000);
      return {
        text: result.stdout.trimEnd(),
        supported: true,
      };
    } catch {
      return {
        text: "",
        supported: false,
      };
    }
  }

  async setClipboard(udid: string, text: string) {
    try {
      await this.shell(
        udid,
        ["cmd", "clipboard", "set", quoteAdbShellArgument(text)],
        5_000,
      );
      return {
        text,
        supported: true,
      };
    } catch {
      return {
        text: "",
        supported: false,
      };
    }
  }

  async viewerAction(udid: string, command: ViewerCommand) {
    return viewerAction(this, udid, command);
  }

  async keyboardEvent(udid: string, event: KeyboardControlPayload) {
    const args = keyboardCommand(event);
    return args ? this.shell(udid, args, 5_000) : emptyAdbResult();
  }

  async touchEvent(udid: string, event: TouchControlPayload) {
    const displaySize = await getDisplaySize(this, udid).catch(() => null);
    const args = touchCommand(event, displaySize);
    return args ? this.shell(udid, args, 5_000) : emptyAdbResult();
  }

  async tap(udid: string, x: number, y: number, signal?: AbortSignal) {
    return this.shell(
      udid,
      ["input", "tap", String(x), String(y)],
      5_000,
      signal,
    );
  }

  async swipe(
    udid: string,
    input: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      durationMs?: number;
    },
  ) {
    return this.shell(udid, swipeArgs(input), 10_000);
  }

  async inputText(udid: string, text: string, signal?: AbortSignal) {
    return inputAndroidText(this.runner, udid, text, signal);
  }

  async keyEvent(udid: string, key: string) {
    return this.shell(udid, ["input", "keyevent", androidKeyCode(key)], 5_000);
  }

  async rotateDisplayTo(udid: string, orientation: ScreenOrientation) {
    return rotateDisplayTo(this, udid, orientation);
  }

  async shellCommand(
    udid: string,
    command: string,
    timeoutMs = 15_000,
    signal?: AbortSignal,
  ) {
    // adb joins arguments before Android's shell parses them.
    return this.shellResult(
      udid,
      ["sh", "-c", quoteAdbShellArgument(command)],
      timeoutMs,
      signal,
    );
  }

  async dumpUi(udid: string, signal?: AbortSignal) {
    return dumpUiHierarchy(this, udid, signal);
  }

  private adb(
    args: string[],
    timeoutMs: number,
    options: { rejectOnNonZero?: boolean; signal?: AbortSignal } = {},
  ) {
    return this.runner.text(args, timeoutMs, options);
  }

  private adbBuffer(args: string[], timeoutMs: number) {
    return this.runner.buffer(args, timeoutMs);
  }
}
