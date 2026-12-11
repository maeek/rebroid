import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  DEVICE_RUNTIME_OBSERVATION,
  type DeviceRuntimeObservationPort,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type {
  ManagedAutomationApplication,
  ManagedAutomationTarget,
} from '../../contracts/android-apps-automation.port';
import {
  runtimeIdentityKey,
  type AndroidRuntimeIdentity,
} from '../../persistence/android-runtime-identity';
import { AndroidAppsQueryService } from './android-apps-query.service';
import { errorBody } from '../../../common/errors/error-body';
import { deviceRuntimeRef } from '../utils/device-runtime-ref';

type ActiveOperations = Map<Promise<unknown>, (() => void) | undefined>;

export class AndroidRuntimeNotRunningError extends ConflictException {}

@Injectable()
export class AndroidAppsRuntimeOperationGate {
  private readonly operations = new Map<string, ActiveOperations>();
  private readonly interrupting = new Set<string>();

  constructor(
    private readonly queries: AndroidAppsQueryService,
    @Inject(DEVICE_RUNTIME_OBSERVATION)
    private readonly runtimes: DeviceRuntimeObservationPort,
  ) {}

  capture(app: ManagedAutomationApplication, signal: AbortSignal) {
    return this.withCurrentRuntime(app, signal, async (target) => target);
  }

  run<T>(
    expected: ManagedAutomationTarget,
    signal: AbortSignal | undefined,
    operation: (app: ManagedAutomationApplication) => Promise<T>,
  ): Promise<T> {
    return this.withCurrentRuntime(expected, signal, (target) => {
      if (target.containerStartedAt !== expected.containerStartedAt) {
        throw this.runtimeChanged();
      }
      return operation(target);
    });
  }

  async withCurrentRuntime<T>(
    expected: AndroidRuntimeIdentity,
    signal: AbortSignal | undefined,
    operation: (
      target: AndroidApplication & { containerStartedAt: string },
      managedAdbHost: string | null,
    ) => Promise<T>,
    cancel?: () => void,
  ): Promise<T> {
    signal?.throwIfAborted();
    const id = expected.id;
    return this.withApplicationOperation(
      id,
      async () => {
        signal?.throwIfAborted();
        const current = await this.queries.getStored(id);
        signal?.throwIfAborted();
        if (
          this.interrupting.has(id) ||
          !current.containerId ||
          current.status !== AndroidApplicationStatus.Running ||
          workflowRuntimeKey(expected) !== workflowRuntimeKey(current)
        ) {
          throw this.runtimeChanged();
        }
        const observed = await this.observeContainer(current, signal);
        signal?.throwIfAborted();
        if (this.interrupting.has(id) || !observed) {
          throw this.runtimeChanged();
        }
        if (!observed.running) {
          throw new AndroidRuntimeNotRunningError(
            this.runtimeChanged().message,
          );
        }
        const { containerStartedAt, managedAdbHost } = observed;
        if (!containerStartedAt) {
          throw this.runtimeChanged();
        }
        return operation({ ...current, containerStartedAt }, managedAdbHost);
      },
      cancel,
    );
  }

  async withApplicationOperation<T>(
    id: string,
    operation: () => Promise<T>,
    cancel?: () => void,
  ): Promise<T> {
    if (this.interrupting.has(id)) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'An Android runtime change is in progress. Try again when it finishes.',
          { retryable: true },
        ),
      );
    }

    const active: ActiveOperations = this.operations.get(id) ?? new Map();
    const pending = Promise.resolve().then(operation);
    active.set(pending, cancel);
    this.operations.set(id, active);
    try {
      return await pending;
    } finally {
      active.delete(pending);
      if (!active.size) this.operations.delete(id);
    }
  }

  /**
   * A missing runtime, or one this device does not own, is reported as not
   * running so callers drop state bound to the previous runtime.
   */
  async observeContainer(
    app: Pick<AndroidApplication, 'id' | 'containerId' | 'networkName'>,
    signal?: AbortSignal,
  ) {
    if (!app.containerId) return null;
    const observed = await this.runtimes.observe(
      deviceRuntimeRef(app, app.containerId),
      signal ? { signal } : undefined,
    );
    if (!observed.exists || !observed.identityVerified) {
      return { running: false, containerStartedAt: null, managedAdbHost: null };
    }
    return {
      running: observed.running,
      containerStartedAt: observed.startedAt,
      managedAdbHost:
        observed.running && !observed.paused ? observed.address : null,
    };
  }

  async interrupt<T>(id: string, operation: () => Promise<T>): Promise<T> {
    if (this.interrupting.has(id)) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'An Android runtime change is in progress. Try again when it finishes.',
          { retryable: true },
        ),
      );
    }
    this.interrupting.add(id);
    try {
      const active = this.operations.get(id);
      for (const cancel of new Set(active?.values())) cancel?.();
      await Promise.allSettled(active?.keys() ?? []);
      return await operation();
    } finally {
      this.interrupting.delete(id);
    }
  }

  async runIfIdle<T>(id: string, operation: () => Promise<T>) {
    if (this.interrupting.has(id) || this.operations.has(id)) return;
    // Admission and the fence are synchronous. There is no admitted work to cancel.
    this.interrupting.add(id);
    try {
      return await operation();
    } finally {
      this.interrupting.delete(id);
    }
  }

  private runtimeChanged() {
    return new ConflictException(
      errorBody(
        'application_state_changed',
        'The Android runtime changed during this workflow run.',
      ),
    );
  }
}

const workflowRuntimeKey = (app: AndroidRuntimeIdentity) =>
  runtimeIdentityKey(app, app.profileName || 'default');
