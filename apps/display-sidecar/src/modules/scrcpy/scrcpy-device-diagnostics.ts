import { Injectable, Logger } from "@nestjs/common";
import { AdbService } from "../adb/adb.service";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { errorMessage, SCRCPY_LOG_CONTEXT } from "./scrcpy-attempt-host";
import {
  compatibilityModeMessage,
  compatibilityProbeServices,
  compatibilityProbeSummary,
  displayDiagnosticPattern,
  latestCompatibilityDiagnostic,
  parseCompatibilityProbe,
  type ScrcpyCompatibilityProbe,
} from "./scrcpy-compatibility";
import {
  scrcpyControlEnabled,
  scrcpyShellQuote,
} from "./scrcpy-server-launcher";
import type { ScrcpyMediaSink, ScrcpyStreamOptions } from "./scrcpy.types";

const SCRCPY_LOGCAT_INTERVAL_MS = 10_000;
const COMPATIBILITY_PROBE_LOGCAT_LINES = 220;
const COMPATIBILITY_PROBE_PROPERTIES = [
  "ro.build.version.release",
  "ro.build.version.sdk",
  "ro.product.brand",
  "ro.product.model",
  "ro.build.id",
  "ro.redroid.version",
  "ro.build.flavor",
] as const;

/** Probes device display compatibility and logs device diagnostics after failures. */
@Injectable()
export class ScrcpyDeviceDiagnostics {
  private readonly logger = new Logger(SCRCPY_LOG_CONTEXT);
  private readonly lastLogcatDiagnosticsAt = new Map<string, number>();

  constructor(
    private readonly adb: AdbService,
    private readonly config: SidecarConfigService,
  ) {}

  /**
   * Reads the device's build properties and, unless `quick`, its services,
   * encoders and recent display logs. Stream startup takes the quick probe:
   * the encoder list and logcat cost seconds on a freshly booted device and
   * only matter after a failure.
   */
  async collectCompatibilityProbe(
    udid: string,
    logPrefix: string,
    { quick = false }: { quick?: boolean } = {},
  ): Promise<ScrcpyCompatibilityProbe | null> {
    try {
      const [probeResult, logcatResult] = await Promise.allSettled([
        this.adb.shell(
          udid,
          // The ADB CLI joins the remote arguments into a single shell command.
          ["sh", "-c", scrcpyShellQuote(compatibilityProbeCommand(quick))],
          quick ? 3_000 : 8_000,
        ),
        this.config.externalAdbEnabled || quick
          ? Promise.resolve(null)
          : this.adb.logcat(udid, COMPATIBILITY_PROBE_LOGCAT_LINES),
      ]);

      const output =
        probeResult.status === "fulfilled" ? probeResult.value.stdout : "";
      const logcat =
        logcatResult.status === "fulfilled"
          ? (logcatResult.value?.stdout ?? "")
          : "";
      const probe = parseCompatibilityProbe(output, logcat);
      this.logger.debug(
        `[${logPrefix}] Android display compatibility probe: ${compatibilityProbeSummary(probe)}`,
      );
      const diagnostic = latestCompatibilityDiagnostic(probe);
      if (diagnostic) {
        this.logger.debug(`[${logPrefix}] diagnostic: ${diagnostic}`);
      }
      return probe;
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] compatibility probe skipped: ${errorMessage(error)}`,
      );
      return null;
    }
  }

  /**
   * Whether Android finished booting: true or false when the device answered,
   * null when it could not be asked.
   */
  /**
   * Waits on the device, for about `maxWaitMs` at most, until Android reports
   * a finished boot. One ADB call polls the property every 250 ms on the
   * device instead of once per host round trip. Returns null when the device
   * cannot be asked or the wait was aborted.
   */
  async waitForBootCompleted(
    udid: string,
    maxWaitMs: number,
    signal?: AbortSignal,
  ): Promise<boolean | null> {
    const polls = Math.max(1, Math.ceil(maxWaitMs / 250));
    // A shell whose sleep takes whole seconds only falls back to slower polls.
    const script = `i=0; while [ "$(getprop sys.boot_completed)" != 1 ] && [ $i -lt ${polls} ]; do sleep 0.25 2>/dev/null || sleep 1; i=$((i+1)); done; getprop sys.boot_completed`;
    try {
      const { stdout } = await this.adb.shell(
        udid,
        ["sh", "-c", scrcpyShellQuote(script)],
        polls * 1_000 + 3_000,
        signal,
      );
      return stdout.trim() === "1";
    } catch {
      return null;
    }
  }

  async isBootCompleted(udid: string): Promise<boolean | null> {
    try {
      const { stdout } = await this.adb.shell(
        udid,
        ["getprop", "sys.boot_completed"],
        2_000,
      );
      return stdout.trim() === "1";
    } catch {
      return null;
    }
  }

  sendCompatibilityStatus(
    sink: ScrcpyMediaSink,
    options: ScrcpyStreamOptions,
    details: { message?: string; diagnostic?: string } = {},
  ) {
    sink.sendStatus({
      type: "compatibility",
      mode: options.compatibilityMode ?? "normal",
      control: scrcpyControlEnabled(this.config, options),
      audio: options.audio,
      message:
        details.message ?? compatibilityModeMessage(options.compatibilityMode),
      diagnostic: details.diagnostic,
    });
  }

  async maybeLogDeviceDiagnostics(
    udid: string,
    logPrefix: string,
    reason: string,
  ) {
    if (!this.config.scrcpyLogcatOnServerExit) {
      return;
    }

    const now = Date.now();
    const last = this.lastLogcatDiagnosticsAt.get(udid) ?? 0;
    if (now - last < SCRCPY_LOGCAT_INTERVAL_MS) {
      return;
    }
    this.lastLogcatDiagnosticsAt.set(udid, now);

    try {
      const result = await this.adb.logcat(udid, 350);
      const lines = result.stdout
        .split(/\r?\n/)
        .filter((line) => displayDiagnosticPattern.test(line))
        .slice(-80);

      if (!lines.length) {
        this.logger.debug(
          `[${logPrefix}] no relevant device logcat lines after ${reason}`,
        );
        return;
      }

      this.logger.debug(
        `[${logPrefix}] recent device diagnostics after ${reason}:\n${lines.map((line) => `[logcat] ${line}`).join("\n")}`,
      );
    } catch (error) {
      this.logger.debug(
        `[${logPrefix}] could not collect device diagnostics after ${reason}: ${errorMessage(error)}`,
      );
    }
  }

  shouldCollectDeviceDiagnostics(reason: string) {
    if (this.config.externalAdbEnabled) return false;
    return (
      reason.startsWith("display server exited") ||
      reason.startsWith("display server launcher exited") ||
      reason.includes("display stream socket") ||
      reason.includes("display stream first keyframe") ||
      reason.includes("display control socket")
    );
  }
}

function compatibilityProbeCommand(quick = false) {
  const props = [
    'echo "== props =="',
    COMPATIBILITY_PROBE_PROPERTIES.map(
      (prop) =>
        `printf '${prop}='; getprop ${prop} 2>/dev/null || true; printf '\\n'`,
    ).join("; "),
  ];
  if (quick) return props.join("; ");
  return [
    ...props,
    'echo "== services =="',
    `for svc in ${compatibilityProbeServices.join(" ")}; do if service check "$svc" 2>/dev/null | grep -qi found; then echo "$svc=found"; else echo "$svc=missing"; fi; done`,
    'echo "== encoders =="',
    'cmd media.codec list 2>/dev/null | grep -Ei "encoder|avc|hevc|h264|h265" | head -80 || dumpsys media.codec 2>/dev/null | grep -Ei "encoder|avc|hevc|h264|h265" | head -80 || true',
  ].join("; ");
}
