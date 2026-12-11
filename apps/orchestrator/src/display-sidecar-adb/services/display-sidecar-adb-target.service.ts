import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  OperationDeadlineExceededError,
  type OperationDeadline,
} from '../../common/operation-deadline';
import { shellQuote } from '../../common/shell-quote';
import {
  GuestCommandFailedException,
  type GuestCommandFailure,
  type GuestCommandResult,
} from '../../device-runtime/contracts/device-guest-shell.port';
import type {
  ViewerTargetError,
  ViewerTargetStatus,
} from '../../device-runtime/contracts/viewer-target-status';
import {
  DOCKER_SIDECAR_SHELL,
  sidecarUnavailableStatus,
  type DockerSidecarShell,
  type DockerSidecarShellPort,
} from '../../docker/contracts/docker-sidecar-shell.port';
import type {
  AdbTargetPreparation,
  AdbTargetPreparationPort,
} from '../contracts/adb-target-preparation.port';
import { isTransientAdbConnectionError } from '../utils/adb-connection-errors';

type AdbStep =
  'initialState' | 'tcp' | 'connect' | 'state' | 'recovery' | 'display';
type AdbPreparation = {
  shell: DockerSidecarShell;
  deadline?: OperationDeadline;
  signal?: AbortSignal;
  elapsedMs: Partial<Record<AdbStep, number>>;
};

/**
 * Prepares ADB targets with the display sidecar's ADB client. The commands
 * run in the sidecar through Docker until the sidecar exposes this itself.
 */
@Injectable()
export class DisplaySidecarAdbTargetService implements AdbTargetPreparationPort {
  private readonly logger = new Logger(DisplaySidecarAdbTargetService.name);

  constructor(
    @Inject(DOCKER_SIDECAR_SHELL)
    private readonly sidecar: DockerSidecarShellPort,
  ) {}

  async connectAdb(
    adbHost: string,
    adbPort: number,
    deadline?: OperationDeadline,
    signal?: AbortSignal,
    purpose?: AdbTargetPreparation,
  ): Promise<ViewerTargetStatus> {
    const shell = await this.sidecar.open({ deadline, signal });
    signal?.throwIfAborted();
    deadline?.throwIfExpired();
    if (!shell) return sidecarUnavailableStatus();
    return this.prepareTarget(
      shell,
      adbHost,
      adbPort,
      deadline,
      signal,
      purpose,
    );
  }

  private async prepareTarget(
    shell: DockerSidecarShell,
    adbHost: string,
    adbPort: number,
    deadline?: OperationDeadline,
    signal?: AbortSignal,
    purpose: AdbTargetPreparation = 'interactive',
  ): Promise<ViewerTargetStatus> {
    const startedAt = performance.now();
    const preparation: AdbPreparation = {
      shell,
      deadline,
      signal,
      elapsedMs: {},
    };
    const target = `${adbHost}:${adbPort}`;
    let outcome: 'reused' | 'reconnected' | 'failed' = 'failed';
    try {
      const existing = await this.probeExistingTransport(preparation, target);
      let connection: ViewerTargetStatus;
      if (existing) {
        connection = existing;
      } else {
        const tcpProbe = await this.probeTcpTarget(
          preparation,
          adbHost,
          adbPort,
        );
        if (tcpProbe) return this.targetFailure(tcpProbe);
        connection = await this.connectTarget(preparation, target);
      }
      if (!connection.connected) {
        return connection;
      }

      if (purpose === 'interactive') {
        await this.prepareAndroidDisplay(preparation, target);
      }
      signal?.throwIfAborted();
      deadline?.throwIfExpired();
      outcome = existing ? 'reused' : 'reconnected';
      return connection;
    } catch (error) {
      preparation.signal?.throwIfAborted();
      if (error instanceof OperationDeadlineExceededError) throw error;
      const viewerError = this.viewerTargetError(error);
      this.logger.warn(
        `Unable to prepare display sidecar ADB target ${adbHost}:${adbPort}: ${viewerError.message}`,
      );
      return this.targetFailure(viewerError);
    } finally {
      this.logger.log({
        event: 'display_sidecar_adb_preparation',
        target,
        purpose,
        outcome,
        stepMs: preparation.elapsedMs,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    }
  }

  private async probeExistingTransport(
    preparation: AdbPreparation,
    target: string,
  ): Promise<ViewerTargetStatus | null> {
    const command = [
      'timeout',
      '--foreground',
      '-k',
      '1s',
      '1s',
      'adb',
      '-s',
      target,
      'get-state',
    ];
    try {
      const state = await this.execStep(
        preparation,
        'initialState',
        command,
        3_000,
      );
      const status = this.targetState(target, command, state);
      return status.connected ? status : null;
    } catch (error) {
      if (
        error instanceof GuestCommandFailedException &&
        this.classifyViewerTargetError(error.details).code === 'adb_unreachable'
      ) {
        return null;
      }
      throw error;
    }
  }

  private async connectTarget(
    preparation: AdbPreparation,
    target: string,
  ): Promise<ViewerTargetStatus> {
    const quotedTarget = shellQuote(target);
    try {
      const connectCommand = [
        'sh',
        '-lc',
        `timeout --foreground -k 1s 10s adb connect ${quotedTarget}`,
      ];
      const output = await this.execStep(
        preparation,
        'connect',
        connectCommand,
        20_000,
      );
      const connectOutput = [output.stdout, output.stderr]
        .filter(Boolean)
        .join('\n');
      if (connectOutput.toLowerCase().includes('offline')) {
        return this.reconnectTarget(preparation, target);
      }
      if (isTransientAdbConnectionError(connectOutput)) {
        return this.targetFailure({
          code: 'adb_unreachable',
          message: connectOutput.trim(),
          retryable: true,
          exitCode: output.exitCode,
          command: connectCommand,
          stdout: output.stdout,
          stderr: output.stderr,
        });
      }

      const stateCommand = [
        'sh',
        '-lc',
        `timeout --foreground -k 1s 10s adb -s ${quotedTarget} get-state 2>&1`,
      ];
      const state = await this.execStep(
        preparation,
        'state',
        stateCommand,
        15_000,
      );
      if (state.stdout.toLowerCase().includes('offline')) {
        return this.reconnectTarget(preparation, target);
      }

      return this.targetState(target, stateCommand, state, connectOutput);
    } catch (error) {
      if (error instanceof GuestCommandFailedException) {
        const { exitCode, stdout, stderr } = error.details;
        if (
          exitCode === 124 ||
          exitCode === 137 ||
          [stdout, stderr].some((output) =>
            output?.toLowerCase().includes('offline'),
          )
        ) {
          return this.reconnectTarget(preparation, target);
        }
      }
      throw error;
    }
  }

  private async reconnectTarget(preparation: AdbPreparation, target: string) {
    const quotedTarget = shellQuote(target);
    const command = [
      'sh',
      '-lc',
      [
        `timeout --foreground -k 1s 5s adb disconnect ${quotedTarget} >/dev/null 2>&1 || true;`,
        `timeout --foreground -k 1s 10s adb connect ${quotedTarget} &&`,
        `timeout --foreground -k 1s 10s adb -s ${quotedTarget} wait-for-device &&`,
        `timeout --foreground -k 1s 5s adb -s ${quotedTarget} get-state`,
      ].join(' '),
    ];
    // A shared ADB daemon restart would drop other applications' transports.
    const state = await this.execStep(preparation, 'recovery', command, 40_000);
    return this.targetState(target, command, state);
  }

  private targetState(
    target: string,
    command: string[],
    state: GuestCommandResult,
    connectOutput?: string,
  ): ViewerTargetStatus {
    if (
      state.stdout.trim().split('\n').at(-1)?.trim().toLowerCase() !== 'device'
    ) {
      return this.targetFailure({
        code: 'adb_unreachable',
        message: `ADB target ${target} is not ready: ${state.stdout.trim() || 'unknown state'}.`,
        retryable: true,
        exitCode: state.exitCode,
        command,
        stdout: state.stdout,
        stderr: state.stderr,
      });
    }

    return {
      configured: true,
      connected: true,
      message: [connectOutput, state.stdout].filter(Boolean).join('\n'),
      error: null,
    };
  }

  private targetFailure(error: ViewerTargetError): ViewerTargetStatus {
    return {
      configured: true,
      connected: false,
      message: error.message,
      error,
    };
  }

  private async prepareAndroidDisplay(
    preparation: AdbPreparation,
    target: string,
  ): Promise<void> {
    const command = [
      'sh',
      '-lc',
      [
        `timeout --foreground 10s adb -s ${shellQuote(target)} shell ${shellQuote(
          [
            'settings put system screen_off_timeout 2147483647 >/dev/null 2>&1 || true',
            'svc power stayon true >/dev/null 2>&1 || true',
            'input keyevent WAKEUP >/dev/null 2>&1 || input keyevent 224 >/dev/null 2>&1 || true',
            'wm dismiss-keyguard >/dev/null 2>&1 || input keyevent MENU >/dev/null 2>&1 || true',
          ].join('; '),
        )}`,
      ].join(' && '),
    ];

    try {
      await this.execStep(preparation, 'display', command, 15_000);
    } catch (error) {
      preparation.signal?.throwIfAborted();
      if (error instanceof OperationDeadlineExceededError) throw error;
      const viewerError = this.viewerTargetError(error);
      this.logger.warn(
        `Unable to prepare Android display for ${target}: ${viewerError.message}`,
      );
    }
  }

  private async probeTcpTarget(
    preparation: AdbPreparation,
    adbHost: string,
    adbPort: number,
  ): Promise<ViewerTargetError | null> {
    const hostLiteral = JSON.stringify(adbHost);
    const portLiteral = JSON.stringify(adbPort);
    const probeCommand = [
      'sh',
      '-lc',
      [
        'node -e',
        shellQuote(
          [
            'const net = require("node:net");',
            `const host = ${hostLiteral};`,
            `const port = ${portLiteral};`,
            'const socket = net.createConnection({ host, port });',
            'socket.setTimeout(3000);',
            'socket.on("connect", () => {',
            '  process.stdout.write(`tcp:${host}:${port} reachable`);',
            '  socket.end();',
            '});',
            'socket.on("timeout", () => {',
            '  process.stderr.write(`tcp probe timed out for ${host}:${port}`);',
            '  socket.destroy();',
            '  process.exit(124);',
            '});',
            'socket.on("error", (error) => {',
            '  process.stderr.write(`tcp probe failed for ${host}:${port}: ${error.message}`);',
            '  process.exit(1);',
            '});',
          ].join(' '),
        ),
      ].join(' '),
    ];

    try {
      await this.execStep(preparation, 'tcp', probeCommand, 5_000);
      return null;
    } catch (error) {
      preparation.signal?.throwIfAborted();
      if (error instanceof OperationDeadlineExceededError) throw error;
      const viewerError = this.viewerTargetError(error);
      return {
        code: 'adb_unreachable',
        message:
          viewerError.stderr?.trim() ||
          viewerError.stdout?.trim() ||
          `TCP probe to ${adbHost}:${adbPort} failed before adb connect.`,
        retryable: true,
        exitCode: viewerError.exitCode,
        command: probeCommand,
        stdout: viewerError.stdout,
        stderr: viewerError.stderr,
      };
    }
  }

  private async execStep(
    { shell, deadline, signal, elapsedMs }: AdbPreparation,
    step: AdbStep,
    command: string[],
    timeoutMs: number,
  ) {
    const mutatesTarget =
      step === 'connect' || step === 'recovery' || step === 'display';
    const guestOptions = mutatesTarget ? { guestTimeoutMs: timeoutMs } : {};
    signal?.throwIfAborted();
    deadline?.throwIfExpired();
    const startedAt = performance.now();
    const remainingMs = deadline?.remainingMs();
    if (
      !mutatesTarget &&
      remainingMs !== undefined &&
      remainingMs < timeoutMs
    ) {
      // Mutations get their guest timeout at admission in the exec adapter.
      const limitSeconds = Math.max(1, remainingMs - 1_000) / 1000;
      command = ['timeout', '-k', '1s', `${limitSeconds}s`, ...command];
    }
    try {
      return await shell.runWithOutput(command, {
        timeoutMs,
        ...(deadline ? { deadline } : {}),
        ...guestOptions,
        ...(signal ? { signal } : {}),
      });
    } finally {
      elapsedMs[step] = Math.round(performance.now() - startedAt);
      signal?.throwIfAborted();
      deadline?.throwIfExpired();
    }
  }

  private viewerTargetError(error: unknown): ViewerTargetError {
    if (error instanceof GuestCommandFailedException) {
      return this.classifyViewerTargetError(error.details);
    }

    const message = getErrorMessage(error, 'Unknown Docker error');
    return {
      code: 'unknown',
      message,
      retryable: false,
      exitCode: null,
      command: null,
      stdout: null,
      stderr: null,
    };
  }

  private classifyViewerTargetError(
    details: GuestCommandFailure,
  ): ViewerTargetError {
    const combinedOutput = [details.stderr, details.stdout]
      .filter(Boolean)
      .join('\n')
      .toLowerCase();

    if (
      details.exitCode === 127 &&
      combinedOutput.includes('adb') &&
      /\b(?:not found|no such file or directory)\b/.test(combinedOutput)
    ) {
      return {
        code: 'adb_missing',
        message: details.message,
        retryable: false,
        exitCode: details.exitCode,
        command: details.command,
        stdout: details.stdout,
        stderr: details.stderr,
      };
    }

    if (
      details.exitCode === 124 ||
      details.exitCode === 137 ||
      /device .* not found/.test(combinedOutput) ||
      combinedOutput.includes('no devices/emulators found') ||
      isTransientAdbConnectionError(combinedOutput)
    ) {
      return {
        code: 'adb_unreachable',
        message: details.message,
        retryable: true,
        exitCode: details.exitCode,
        command: details.command,
        stdout: details.stdout,
        stderr: details.stderr,
      };
    }

    return {
      code: 'unknown',
      message: details.message,
      retryable: false,
      exitCode: details.exitCode,
      command: details.command,
      stdout: details.stdout,
      stderr: details.stderr,
    };
  }
}
