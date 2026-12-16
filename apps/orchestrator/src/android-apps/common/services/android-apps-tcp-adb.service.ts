import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { OperationDeadline } from '../../../common/operation-deadline';
import {
  DEVICE_GUEST_SHELL,
  type DeviceGuestShellPort,
  type GuestCommandResult,
} from '../../../device-runtime/contracts/device-guest-shell.port';
import {
  RUNTIME_ERROR_CLASSIFIER,
  type RuntimeErrorClassifierPort,
} from '../../../device-runtime/contracts/runtime-error-classifier.port';
import {
  RUNTIME_HOST_CAPABILITIES,
  type RuntimeHostCapabilitiesPort,
} from '../../../device-runtime/contracts/runtime-host-capabilities.port';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import {
  adbGuestGuardPartial,
  adbGuestGuardScript,
  adbGuestGuardUnavailable,
} from '../utils/android-adb-guest-guard';

type TcpAdbTarget = { containerId: string; adbPort: number };
const guestTimeoutMs = 10_000;

@Injectable()
export class AndroidAppsTcpAdbService {
  private readonly logger = new Logger(AndroidAppsTcpAdbService.name);

  constructor(
    @Inject(DEVICE_GUEST_SHELL)
    private readonly guest: DeviceGuestShellPort,
    @Inject(RUNTIME_ERROR_CLASSIFIER)
    private readonly runtimeErrors: RuntimeErrorClassifierPort,
    private readonly redroid: RedroidRuntimeConfigService,
    @Inject(RUNTIME_HOST_CAPABILITIES)
    private readonly capabilities: RuntimeHostCapabilitiesPort,
  ) {}

  async prepare(
    target: TcpAdbTarget,
    deadline: OperationDeadline,
    signal?: AbortSignal,
  ): Promise<GuestCommandResult> {
    if (
      !target.containerId ||
      !Number.isInteger(target.adbPort) ||
      target.adbPort < 1 ||
      target.adbPort > 65_535
    ) {
      throw new Error('A container and valid TCP ADB port are required.');
    }
    const command = [
      'sh',
      '-lc',
      [
        'set -e',
        `port=${target.adbPort}`,
        adbGuestGuardScript(target.adbPort, this.redroid.privileged),
        // A privileged device reaches the host, so it must not expose root adbd to its own apps.
        'if ! adb_guard; then',
        this.redroid.privileged
          ? '  echo "Could not block apps on the device from connecting to it. Load the iptable_filter and ip6table_filter kernel modules on the host." >&2; exit 3'
          : `  echo "${adbGuestGuardUnavailable}"`,
        'fi',
        `[ -z "$adb_guard_partial" ] || echo "${adbGuestGuardPartial}"`,
        'persist_port="$(getprop persist.adb.tcp.port 2>/dev/null || true)"',
        'service_port="$(getprop service.adb.tcp.port 2>/dev/null || true)"',
        'adbd_state="$(getprop init.svc.adbd 2>/dev/null || true)"',
        'if { [ "$persist_port" = "$port" ] || [ "$service_port" = "$port" ]; } && [ "$adbd_state" = "running" ]; then',
        '  echo "Redroid TCP ADB already enabled."',
        '  exit 0',
        'fi',
        'setprop persist.adb.tcp.port "$port"',
        'setprop service.adb.tcp.port "$port"',
        '[ "$adbd_state" != "running" ] || stop adbd',
        'start adbd',
        'echo "Redroid TCP ADB enabled and adbd restarted."',
      ].join('\n'),
    ];
    for (let attempt = 1; ; attempt += 1) {
      signal?.throwIfAborted();
      deadline.throwIfExpired();
      try {
        const result = await this.guest.runWithOutput(
          target.containerId,
          command,
          { deadline, signal, guestTimeoutMs },
        );
        if (this.redroid.privileged) {
          const partial = result.stdout.includes(adbGuestGuardPartial);
          this.capabilities.recordAdbAppRule(!partial);
          if (partial) {
            this.logger.warn({
              message:
                'A device that can reach the host blocks apps from its ADB port only: the host lacks xt_owner or xt_addrtype.',
              containerId: target.containerId,
            });
          }
        }
        if (result.stdout.includes(adbGuestGuardUnavailable)) {
          this.logger.warn({
            message:
              'Could not block apps on an unprivileged device from its ADB port.',
            containerId: target.containerId,
          });
        }
        return result;
      } catch (error) {
        signal?.throwIfAborted();
        deadline.throwIfExpired();
        if (
          attempt === 3 ||
          !this.runtimeErrors.isTransientTransportError(error)
        ) {
          throw error;
        }
        await delay(
          Math.min(500 * attempt, deadline.remainingMs()),
          undefined,
          { signal },
        );
      }
    }
  }
}
