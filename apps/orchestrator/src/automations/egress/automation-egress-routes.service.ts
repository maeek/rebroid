import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { hasActionInputBinding } from '@rebroid/core/automation/command-registry';
import {
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import { errorBody } from '../../common/errors/error-body';
import { getErrorMessage } from '../../common/error-message';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
} from '../../android-apps/contracts/android-apps-automation.port';
import {
  EGRESS_GATEWAYS,
  egressGatewayStateLabels,
  type EgressGatewayRouteSummary,
  type EgressGatewayState,
  type EgressGatewaysPort,
} from '../../egress-gateways/contracts/egress-gateways.port';
import {
  assertEgressRoutingEnabled,
  isEgressRoutingEnabled,
} from '../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AutomationCommandFailure } from '../commands/automation-command-failure';
import { workflowInputReference } from '../definition/workflow-inputs';
import { AutomationRunStatus } from '../entities/automation-run.entity';
import type { AutomationRunEgressRestore } from '../entities/automation-run-egress-restore.entity';
import { AutomationRunEgressRestoresRepository } from '../persistence/automation-run-egress-restores.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';

export const setEgressGatewayCommand = 'container.network.setEgressGateway';

const activeRunStatuses = new Set<AutomationRunStatus>([
  AutomationRunStatus.Queued,
  AutomationRunStatus.Running,
]);

export interface RunRouteRequest {
  runId: string;
  deviceId: string;
  /** Gateway id or name; null routes the device Direct. */
  gateway: string | null;
  waitForExitIpChange?: boolean;
  /** The device agent chose the switch: it must target a gateway that is connected now. */
  aiDriven?: boolean;
  signal?: AbortSignal;
}

export interface RunRouteResult {
  gatewayId: string | null;
  gatewayName: string | null;
  state: EgressGatewayState | null;
  exitIp: string | null;
  exitCountry: string | null;
}

/**
 * Run-scoped egress routes. A run's switch first records the route it found,
 * and the route is put back when the run finishes, is canceled or is
 * recovered after a restart. Switches and restores of one device run one at
 * a time, and each goes through the device's policy gate.
 */
@Injectable()
export class AutomationEgressRoutesService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AutomationEgressRoutesService.name);
  private readonly devices = new KeyedSerialQueue<string>();
  private retryTimer: NodeJS.Timeout | null = null;
  private retryDelayMs: number | null = null;
  private destroyed = false;
  private unregisterPendingRestores?: () => void;

  readonly timing = {
    /** How long a switch waits for its gateway to report `connected`. */
    connectedTimeoutMs: 60_000,
    pollMs: 1_000,
    /** How long a switch waits for the exit IP to change. */
    exitIpTimeoutMs: 90_000,
    exitIpPollMs: 5_000,
    /** How long a switch or restore waits for another policy change of the device. */
    busyTimeoutMs: 15_000,
    busyRetryMs: 250,
    retryInitialMs: 5_000,
    retryMaxMs: 300_000,
  };

  constructor(
    private readonly restores: AutomationRunEgressRestoresRepository,
    private readonly runs: AutomationRunsRepository,
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly apps: AndroidAppsAutomationPort,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: EgressGatewaysPort,
    private readonly features: FeatureFlagsService,
  ) {}

  onModuleInit() {
    // A pending restore keeps its gateway in use, so deleting it or turning the feature off is refused.
    this.unregisterPendingRestores = this.gateways.registerPendingRestores(
      (gatewayId) => this.restores.listDevicesAwaitingGateway(gatewayId),
    );
  }

  onModuleDestroy() {
    this.unregisterPendingRestores?.();
    this.unregisterPendingRestores = undefined;
    this.destroyed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /**
   * Checks before preparation that every gateway the workflow names exists and
   * that egress gateways are on. Gateways bound to step outputs are checked
   * when the step runs.
   */
  async assertRunRoutesAvailable(
    definition: AutomationDefinition,
    inputs: Record<string, string> = {},
  ) {
    const names = new Set<string>();
    visitAutomationSteps(definition.spec.steps, (step) => {
      if (!('uses' in step) || step.uses !== setEgressGatewayCommand) return;
      const value = step.with.gateway;
      if (hasActionInputBinding(value)) return;
      const input = workflowInputReference(value);
      const gateway = input === undefined ? value : inputs[input];
      if (typeof gateway === 'string' && gateway.trim())
        names.add(gateway.trim());
    });
    if (!names.size) return;
    assertEgressRoutingEnabled(this.features);
    for (const name of names) await this.findGateway(name);
  }

  /** Switches the run's device and waits until the new route carries traffic. */
  async setRunRoute(request: RunRouteRequest): Promise<RunRouteResult> {
    const { signal } = request;
    const gateway =
      request.gateway === null ? null : await this.findGateway(request.gateway);
    if (gateway) {
      assertEgressRoutingEnabled(this.features);
      // The agent picked the gateway; its state is read now, not from what it saw.
      if (request.aiDriven && gateway.state !== 'connected')
        throw new AutomationCommandFailure(
          `Egress gateway "${gateway.name}" is ${egressGatewayStateLabels[gateway.state]}. Choose a connected gateway.`,
          'failed',
        );
    }
    if (request.waitForExitIpChange && !gateway)
      throw new AutomationCommandFailure(
        'Waiting for a new exit IP needs an egress gateway.',
        'unsupported',
      );
    const previousExitIp = request.waitForExitIpChange
      ? await this.currentExitIp(request.deviceId)
      : null;
    signal?.throwIfAborted();

    const route = await this.switchRoute(
      request.runId,
      request.deviceId,
      gateway?.id ?? null,
      signal,
    );
    if (route.networkPolicyStatus !== 'applied')
      throw new AutomationCommandFailure(
        `The device's network policy was not installed: ${route.networkPolicyMessage ?? route.networkPolicyStatus ?? 'unknown status'}.`,
        'failed',
      );
    if (!gateway)
      return {
        gatewayId: null,
        gatewayName: null,
        state: null,
        exitIp: null,
        exitCountry: null,
      };

    const connected = await this.waitUntilConnected(gateway, signal);
    const exit = request.waitForExitIpChange
      ? await this.waitForExitIpChange(connected, previousExitIp, signal)
      : null;
    return {
      gatewayId: connected.id,
      gatewayName: connected.name,
      state: connected.state,
      exitIp: exit?.exitIp ?? null,
      exitCountry: exit?.country ?? null,
    };
  }

  /**
   * Puts back every route the run changed, newest first. Never throws: false
   * when a route could not be restored yet, and a background retry tries again.
   */
  async restoreRun(runId: string) {
    let restored: boolean;
    try {
      restored = await this.applyRecords(
        await this.restores.listUnapplied({ runId }),
      );
    } catch (error) {
      this.logger.warn(
        `Could not restore the egress routes of automation run ${runId}: ${getErrorMessage(error)}`,
      );
      restored = false;
    }
    if (!restored) this.scheduleRetry();
    return restored;
  }

  /** Restores the records of every run that is no longer queued or running. */
  async restorePending() {
    const records = await this.restores.listUnapplied();
    const finished: AutomationRunEgressRestore[] = [];
    for (const record of records) {
      if (!(await this.isActive(record.runId))) finished.push(record);
    }
    const restored = await this.applyRecords(finished);
    if (restored) this.retryDelayMs = null;
    else this.scheduleRetry();
    return restored;
  }

  private async switchRoute(
    runId: string,
    deviceId: string,
    gatewayId: string | null,
    signal?: AbortSignal,
  ) {
    return this.devices.run(deviceId, async () => {
      // A finished run's route goes back before this run records the route it found.
      const stale = [];
      for (const record of await this.restores.listUnapplied({
        deviceId,
        notRunId: runId,
      })) {
        if (!(await this.isActive(record.runId))) stale.push(record);
      }
      for (const record of stale) {
        if (!(await this.applyRecord(record, signal)))
          throw new ConflictException(
            errorBody(
              'conflict',
              'The route a previous run changed could not be restored yet. Try again later.',
              { statusCode: 409, retryable: true },
            ),
          );
      }
      return this.whenGateFree(signal, () =>
        this.apps.setEgressRoute(deviceId, gatewayId, {
          beforeChange: (previous) =>
            this.restores.recordIfAbsent(runId, deviceId, previous),
        }),
      );
    });
  }

  private async applyRecords(records: AutomationRunEgressRestore[]) {
    let restored = true;
    for (const record of records) {
      const applied = await this.devices.run(record.deviceId, () =>
        this.applyRecord(record),
      );
      restored &&= applied;
    }
    return restored;
  }

  /** True when the record is applied or can never be. The caller holds the device's queue. */
  private async applyRecord(
    record: AutomationRunEgressRestore,
    signal?: AbortSignal,
  ) {
    const abandon = (reason: string) => {
      this.logger.warn(
        `Could not restore the egress route of device ${record.deviceId} after automation run ${record.runId}: ${reason}`,
      );
      return this.restores.markApplied(record.id).then(() => true);
    };
    try {
      if (record.previousGatewayId !== null) {
        if (!isEgressRoutingEnabled(this.features))
          return await abandon('egress gateways are turned off.');
        const previous = await this.gateways.describeGateways([
          record.previousGatewayId,
        ]);
        if (!previous.has(record.previousGatewayId))
          return await abandon('its previous gateway was deleted.');
      }
      await this.whenGateFree(signal, () =>
        this.apps.setEgressRoute(record.deviceId, record.previousGatewayId),
      );
      await this.restores.markApplied(record.id);
      return true;
    } catch (error) {
      if (error instanceof NotFoundException)
        return abandon('the device no longer exists.');
      signal?.throwIfAborted();
      this.logger.warn(
        `Restoring the egress route of device ${record.deviceId} after automation run ${record.runId} failed: ${getErrorMessage(error)}`,
      );
      return false;
    }
  }

  /** Retries while another policy change of the device holds its gate. */
  private async whenGateFree<T>(
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const deadline = Date.now() + this.timing.busyTimeoutMs;
    for (;;) {
      signal?.throwIfAborted();
      try {
        return await operation();
      } catch (error) {
        if (!isBusy(error) || Date.now() >= deadline) throw error;
      }
      await delay(this.timing.busyRetryMs, undefined, { signal });
    }
  }

  private async waitUntilConnected(
    gateway: EgressGatewayRouteSummary,
    signal?: AbortSignal,
  ) {
    const deadline = Date.now() + this.timing.connectedTimeoutMs;
    for (;;) {
      const current = (await this.gateways.describeGateways([gateway.id])).get(
        gateway.id,
      );
      if (!current)
        throw new AutomationCommandFailure(
          `Egress gateway "${gateway.name}" was deleted.`,
          'failed',
        );
      if (current.state === 'connected') return current;
      if (Date.now() >= deadline)
        throw new AutomationCommandFailure(
          `Egress gateway "${current.name}" did not connect (${egressGatewayStateLabels[current.state]}).`,
          'failed',
        );
      await delay(this.timing.pollMs, undefined, { signal });
    }
  }

  private async waitForExitIpChange(
    gateway: EgressGatewayRouteSummary,
    previousExitIp: string | null,
    signal?: AbortSignal,
  ) {
    const deadline = Date.now() + this.timing.exitIpTimeoutMs;
    for (;;) {
      const test = await this.gateways
        .testConnection(gateway.id)
        .catch(() => null);
      signal?.throwIfAborted();
      if (test && test.exitIp !== previousExitIp) return test;
      if (Date.now() >= deadline)
        throw new AutomationCommandFailure(
          test
            ? `The exit IP did not change from ${test.exitIp}.`
            : `Egress gateway "${gateway.name}" could not report its exit IP.`,
          'failed',
        );
      await delay(this.timing.exitIpPollMs, undefined, { signal });
    }
  }

  /** The exit IP of the device's current gateway; null for Direct or when the test fails. */
  private async currentExitIp(deviceId: string) {
    const device = await this.apps.get(deviceId);
    const gatewayId = device.egressGatewayId ?? null;
    if (!gatewayId) return null;
    const test = await this.gateways
      .testConnection(gatewayId)
      .catch(() => null);
    return test?.exitIp ?? null;
  }

  private async findGateway(idOrName: string) {
    const gateway = await this.gateways.findGateway(idOrName.trim());
    if (!gateway)
      throw new AutomationCommandFailure(
        `Egress gateway "${idOrName.trim()}" does not exist.`,
        'not_found',
      );
    return gateway;
  }

  private async isActive(runId: string) {
    const run = await this.runs.findById(runId);
    return run ? activeRunStatuses.has(run.status) : false;
  }

  private scheduleRetry() {
    if (this.destroyed || this.retryTimer) return;
    const delayMs = this.retryDelayMs ?? this.timing.retryInitialMs;
    this.retryDelayMs = Math.min(delayMs * 2, this.timing.retryMaxMs);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.restorePending().catch((error: unknown) => {
        this.logger.warn(
          `Retrying egress route restores failed: ${getErrorMessage(error)}`,
        );
        this.scheduleRetry();
      });
    }, delayMs);
    this.retryTimer.unref();
  }
}

const isBusy = (error: unknown) => {
  if (!(error instanceof HttpException) || error.getStatus() !== 409)
    return false;
  const body = error.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { code?: unknown }).code === 'application_busy'
  );
};
