import {
  errorMessage,
  type ActiveScrcpySource,
  type ScrcpyAttemptHost,
} from "./scrcpy-attempt-host";
import {
  compatibilityProbeSummary,
  initialScrcpyAudioCodec,
  latestCompatibilityDiagnostic,
  planScrcpyInitialRetry,
  planScrcpyRestart,
  planScrcpyRestartBackoff,
  type ScrcpyCompatibilityProbe,
} from "./scrcpy-compatibility";
import type { ScrcpyAttemptResult, ScrcpyStreamOptions } from "./scrcpy.types";
import { displayBootWaitMs } from "../display/viewer/src/startup-budget";

/** Each on-device boot wait is one ADB call, so a closed client stops it within this. */
const bootWaitChunkMs = 5_000;

/**
 * Runs capture attempts for one display source until its consumers leave:
 * restarts ended attempts with backoff and retries a failed first start with
 * a compatible profile. Retry and stop ordering is protected; see the display
 * sidecar README.
 */
export class ScrcpySourceRun {
  private clientClosed = false;
  private readonly clientClose = new AbortController();
  private stopCurrentAttempt: (() => Promise<void>) | null = null;
  private streamedOnce = false;
  private restartAttempt = 0;
  private effectiveOptions: ScrcpyStreamOptions;
  private compatibilityProbe: ScrcpyCompatibilityProbe | null = null;
  private readonly logPrefix: string;

  constructor(
    private readonly host: ScrcpyAttemptHost,
    private readonly options: ScrcpyStreamOptions,
    private readonly source: ActiveScrcpySource,
  ) {
    this.effectiveOptions = host.streamSessions.beginStream({
      ...options,
      constrainedBaseline: host.config.externalAdbEnabled,
      requestedProfile: {
        codec: options.codec,
        maxSize: options.maxSize,
        maxFps: options.maxFps,
        bitrate: options.bitrate,
        iFrameInterval: options.iFrameInterval ?? 1,
        audio: options.audio,
        control: options.control ?? true,
      },
    });
    this.logPrefix = `[scrcpy:${options.udid}:${options.sessionId}]`;
  }

  async run(): Promise<void> {
    const { host, options, source } = this;
    this.compatibilityProbe = await source.compatibility;
    if (!source.stream.isOpen()) return;
    this.selectInitialAudioCodec();
    if (source.stream.consumerCount() === 0 && !source.prewarmed) {
      host.closeSource(
        options.sessionId,
        1000,
        "Display source has no consumers",
      );
      return;
    }
    host.diagnostics.sendCompatibilityStatus(
      options.sink,
      this.effectiveOptions,
      {
        message: compatibilityProbeSummary(this.compatibilityProbe),
      },
    );
    this.stopAttemptOnClientClose();
    await this.waitForBoot();

    while (!this.clientClosed && options.sink.isOpen()) {
      try {
        const result = await host.streamRawVideoAttempt(
          this.effectiveOptions,
          (stop) => {
            this.stopCurrentAttempt = stop;
          },
        );
        this.stopCurrentAttempt = null;
        if (this.clientClosed || !options.sink.isOpen()) return;

        this.streamedOnce = true;
        this.planRestart(result);
        await this.reconnect(`: ${result.reason}`, result.durationMs);
      } catch (error) {
        this.stopCurrentAttempt = null;
        if (this.clientClosed || !options.sink.isOpen()) return;
        if (this.streamedOnce) {
          await this.reconnect(` setup failure: ${errorMessage(error)}`);
          continue;
        }

        const diagnostics = await host.diagnostics
          .collectCompatibilityProbe(
            options.udid,
            `scrcpy:${options.udid}:${options.sessionId}`,
          )
          .catch(() => this.compatibilityProbe);
        if (this.clientClosed || !options.sink.isOpen()) return;
        const delayMs = this.planInitialRetry(error, diagnostics);
        await host.delay(delayMs);
      }
    }
  }

  /**
   * Holds the first capture until Android reports a finished boot, so a
   * viewer opened during boot starts streaming as soon as it completes
   * instead of failing attempts into compatibility fallbacks. A device that
   * cannot be asked is left to the normal start-up retries.
   */
  private async waitForBoot() {
    const { host, options } = this;
    if ((await host.diagnostics.isBootCompleted(options.udid)) !== false) {
      return;
    }
    host.logger.debug(
      `${this.logPrefix} waiting for Android to finish booting`,
    );
    const deadline = Date.now() + displayBootWaitMs;
    while (
      !this.clientClosed &&
      options.sink.isOpen() &&
      Date.now() < deadline
    ) {
      const booted = await host.diagnostics.waitForBootCompleted(
        options.udid,
        Math.min(bootWaitChunkMs, deadline - Date.now()),
        this.clientClose.signal,
      );
      if (booted !== false) return;
    }
  }

  private selectInitialAudioCodec() {
    const options = this.effectiveOptions;
    if (options.audio && options.audioCodec === undefined) {
      this.effectiveOptions = {
        ...options,
        audioCodec: initialScrcpyAudioCodec(
          this.compatibilityProbe,
          this.host.rawAudioAvailable(),
        ),
      };
    }
  }

  private stopAttemptOnClientClose() {
    const { host, options } = this;
    options.sink.onClose((code, reason) => {
      this.clientClosed = true;
      this.clientClose.abort();
      host.logger.debug(
        `[scrcpy:${options.udid}:${options.sessionId}] stream client closed code=${code ?? "unknown"} reason=${reason?.toString() || ""}`,
      );
      host.runInBackground(
        this.stopCurrentAttempt?.(),
        `[scrcpy:${options.udid}:${options.sessionId}] client close cleanup`,
      );
    });
  }

  private backoff(durationMs?: number) {
    const next = planScrcpyRestartBackoff(this.restartAttempt, durationMs);
    this.restartAttempt = next.attempt;
    return next.delayMs;
  }

  private async reconnect(cause: string, durationMs?: number) {
    const delayMs = this.backoff(durationMs);
    this.host.logger.debug(
      `${this.logPrefix} restarting display stream after${cause}; delayMs=${delayMs}`,
    );
    this.options.sink.sendStatus({
      type: "reconnecting",
      message: "Reconnecting live display...",
    });
    await this.host.delay(delayMs);
  }

  /** Applies the restart plan for an attempt that ended after streaming. */
  private planRestart(result: ScrcpyAttemptResult) {
    const { host, logPrefix, options } = this;
    const restart = planScrcpyRestart(
      this.effectiveOptions,
      result,
      host.streamSessions.isAudioDisabled(this.effectiveOptions.sessionId),
      host.streamSessions.usesRawAudio(this.effectiveOptions.sessionId),
    );
    this.effectiveOptions = restart.options;
    if (restart.switchesToRawAudio) {
      host.logger.debug(
        `${logPrefix} retrying with raw audio encoded by the sidecar`,
      );
    }
    if (restart.disablesAudio) {
      host.streamSessions.markAudioDisabled(this.effectiveOptions.sessionId);
      host.diagnostics.sendCompatibilityStatus(
        options.sink,
        this.effectiveOptions,
      );
      host.logger.debug(
        `${logPrefix} Android audio configuration failed; retrying with video only`,
      );
      options.sink.sendStatus({
        type: "audio-disabled",
        message: "Android audio capture failed; continuing with video only.",
      });
    }
  }

  /**
   * Applies the retry plan for a first start that failed and returns the
   * retry delay. Throws the failure when no compatible profile is left.
   */
  private planInitialRetry(
    error: unknown,
    diagnostics: ScrcpyCompatibilityProbe | null,
  ) {
    const { host, logPrefix, options } = this;
    const retry = planScrcpyInitialRetry(
      this.effectiveOptions,
      errorMessage(error),
      diagnostics,
      host.rawAudioAvailable(),
    );
    if (!retry) throw error;

    this.effectiveOptions = retry.options;
    if (retry.disablesAudio) {
      host.streamSessions.markAudioDisabled(this.effectiveOptions.sessionId);
    }
    const delayMs = this.backoff();
    host.logger.debug(
      `${logPrefix} initial display stream setup failed: ${errorMessage(error)}; retrying with ${retry.description}; delayMs=${delayMs}`,
    );
    if (retry.disablesAudio) {
      options.sink.sendStatus({
        type: "audio-disabled",
        message:
          "Android could not configure the audio stream; continuing with video only.",
      });
    }
    const diagnostic = latestCompatibilityDiagnostic(diagnostics);
    host.diagnostics.sendCompatibilityStatus(
      options.sink,
      this.effectiveOptions,
      {
        message: compatibilityProbeSummary(diagnostics),
        diagnostic,
      },
    );
    options.sink.sendStatus({
      type: "reconnecting",
      message: retry.reconnectMessage,
      diagnostic,
    });
    return delayMs;
  }
}
