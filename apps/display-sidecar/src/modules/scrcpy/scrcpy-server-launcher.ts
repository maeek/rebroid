import { Injectable, Logger } from "@nestjs/common";
import { AdbService, type AdbChildProcess } from "../adb/adb.service";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import {
  errorMessage,
  SCRCPY_LOG_CONTEXT,
  type ScrcpyServerLaunch,
} from "./scrcpy-attempt-host";
import { buildScrcpyServerOptions } from "./scrcpy-server-options";
import type { ScrcpyStreamOptions, ScrcpyTunnelMode } from "./scrcpy.types";

export const scrcpyShellQuote = (value: string) =>
  `'${value.replace(/'/g, `'\\''`)}'`;

/** Whether a stream asks scrcpy for its control socket. */
export const scrcpyControlEnabled = (
  config: SidecarConfigService,
  options: ScrcpyStreamOptions,
) => config.scrcpyControlChannel && options.control !== false;

/** Launches and stops the scrcpy server process on the device. */
@Injectable()
export class ScrcpyServerLauncher {
  private readonly logger = new Logger(SCRCPY_LOG_CONTEXT);

  constructor(
    private readonly adb: AdbService,
    private readonly config: SidecarConfigService,
  ) {}

  createScid() {
    return Math.floor(Math.random() * 0x7fffffff)
      .toString(16)
      .padStart(8, "0");
  }

  startServer(
    options: ScrcpyStreamOptions,
    scid: string,
    socketName: string,
    tunnelMode: ScrcpyTunnelMode,
    serverClasspath: string,
  ): ScrcpyServerLaunch {
    const serverOptions = buildScrcpyServerOptions(options, scid, tunnelMode, {
      version: this.config.scrcpyVersion,
      logLevel: this.config.scrcpyServerLogLevel,
      controlEnabled: scrcpyControlEnabled(this.config, options),
      videoEncoder: this.config.scrcpyVideoEncoder,
      passive: this.config.externalAdbEnabled,
    });

    const serverCommand = [
      "app_process",
      "/",
      "com.genymobile.scrcpy.Server",
      ...serverOptions,
    ];

    const detached = this.shouldLaunchDetached(tunnelMode);
    const quoted = [
      `CLASSPATH=${scrcpyShellQuote(serverClasspath)}`,
      ...serverCommand.map((part) => scrcpyShellQuote(part)),
    ].join(" ");
    const shellCommand = detached
      ? [`trap '' HUP; ${quoted} </dev/null >/dev/null 2>&1 &`]
      : [`CLASSPATH=${serverClasspath}`, ...serverCommand];
    const command = ["-s", options.udid, "shell", ...shellCommand];
    this.logger.debug(
      `[scrcpy:${options.udid}:${socketName}] ${command.join(" ")}`,
    );
    return { process: this.adb.spawnAdb(command), detached };
  }

  private shouldLaunchDetached(tunnelMode: ScrcpyTunnelMode) {
    const launchMode = this.config.scrcpyServerLaunchMode;
    if (this.config.externalAdbEnabled || launchMode === "shell") return false;
    return launchMode === "detached" || tunnelMode !== "reverse";
  }

  async stopDetachedServer(udid: string, scid: string, logPrefix: string) {
    try {
      await this.adb.shell(
        udid,
        [
          "sh",
          "-c",
          `pkill -f ${scrcpyShellQuote(`com.genymobile.scrcpy.Server.*scid=${scid}`)} >/dev/null 2>&1 || true`,
        ],
        3_000,
      );
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] detached scrcpy cleanup skipped: ${errorMessage(error)}`,
      );
    }
  }

  pipeServerLogs(
    child: AdbChildProcess,
    logPrefix: string,
    onLine?: (line: string) => void,
  ) {
    for (const stream of [child.stderr, child.stdout]) {
      stream.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/\r?\n/)) {
          if (!line.trim()) continue;
          onLine?.(line.trim());
          this.logger.debug(`[${logPrefix}] ${line}`);
        }
      });
    }
  }
}
