import { storedDefinitionJson } from '../testing/stored-definition-json';
import { ConflictException } from '@nestjs/common';
import { genericFailureMessage } from '../../common/errors/public-failure-message';
import { MetricsService } from '../../metrics/metrics.service';
import { AndroidApplicationStatus } from '../../android-apps/contracts/android-application-status';
import { ApplicationProfileMode } from '../../android-apps/contracts/application-profile-mode';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { Automation } from '../entities/automation.entity';
import { AutomationAuthorizationError } from './automation-run-authorization.service';
import { AutomationRunAdmissionService } from './automation-run-admission.service';
import { AutomationRunExecutionService } from './automation-run-execution.service';
import { AutomationRunnerService } from './automation-runner.service';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { needsOf } from '../testing/command-registry';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { AutomationRunStartPolicy } from './automation-runner-options';

const queuedRun = {
  id: 'run-1',
  automationId: 'automation-1',
  ownerUserId: 'owner-1',
  targetDeviceId: 'app-1',
  targetProfileMode: null,
  targetProfileName: null,
  trigger: 'manual',
  status: AutomationRunStatus.Queued,
  startedAt: null,
};

const inputs = [{ key: 'machine', type: 'android', required: true }];

const runnable = {
  definition: { spec: { inputs, steps: [] } },
  entity: { id: 'automation-1', ownerUserId: 'owner-1' },
  ephemeral: true,
};

const target = {
  id: 'app-1',
  status: AndroidApplicationStatus.Running,
  profileMode: ApplicationProfileMode.Persistent,
  profileName: 'default',
};

const stoppedTarget = { ...target, status: AndroidApplicationStatus.Stopped };

const startIfNeeded = {
  startPolicy: AutomationRunStartPolicy.StartIfNeeded,
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
};

const egressRoutesFake = () => ({
  assertRunRoutesAvailable: jest.fn().mockResolvedValue(undefined),
  restoreRun: jest.fn().mockResolvedValue(true),
});

const runInput = () => ({
  runId: queuedRun.id,
  automationId: queuedRun.automationId,
  abortSignal: new AbortController().signal,
  targetOptions: {},
  admitTargetWork: <T>(operation: () => Promise<T>) => operation(),
});

const createExecution = ({
  getTarget = jest.fn().mockResolvedValue(target),
  start = jest.fn().mockResolvedValue(stoppedTarget),
  executeSteps = jest.fn().mockResolvedValue({ failed: false }),
  assertAllowed = jest.fn().mockResolvedValue({ canUseInternet: false }),
  resolve = jest.fn().mockResolvedValue(runnable),
  assertEnabled = jest.fn(),
  egressRoutes = egressRoutesFake(),
} = {}) => {
  const runs = {
    findById: jest.fn().mockResolvedValue(queuedRun),
  };
  const events = {
    transitionRun: jest.fn(),
    emitWhileQueued: jest.fn(),
  };
  const ephemeral = { delete: jest.fn() };
  const metrics = new MetricsService();
  const service = new AutomationRunExecutionService(
    runs as never,
    events as never,
    { resolve } as never,
    { executeSteps } as never,
    androidWorkflowTargets({
      get: getTarget,
      start,
      captureAutomationTarget: async (app: typeof target) => ({
        ...app,
        containerStartedAt: '2026-11-12T10:00:00Z',
      }),
    }),
    ephemeral as never,
    metrics,
    { assertEnabled } as never,
    egressRoutes as never,
    { assertAllowed } as never,
    { needsOf } as never,
  );
  return {
    service,
    events,
    ephemeral,
    metrics,
    getTarget,
    start,
    executeSteps,
    assertAllowed,
    egressRoutes,
  };
};

describe('AutomationRunExecutionService', () => {
  it('fails an AI workflow before starting Android once AI has been turned off', async () => {
    const { service, events, executeSteps, start } = createExecution({
      resolve: jest.fn().mockResolvedValue({
        ...runnable,
        definition: { spec: { steps: [{ uses: 'ai.run', with: {} }] } },
      }),
      getTarget: jest.fn().mockResolvedValue(stoppedTarget),
      assertEnabled: jest.fn(() => {
        throw new Error('AI is turned off.');
      }),
    });

    await service.execute({ ...runInput(), targetOptions: startIfNeeded });

    expect(start).not.toHaveBeenCalled();
    expect(executeSteps).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: 'AI is turned off.',
      }),
      undefined,
    );
  });

  it('records target preparation before execution for a workflow that starts Android', async () => {
    const startRequest = deferred<typeof stoppedTarget>();
    const startEntered = deferred<void>();
    const { service, events, executeSteps } = createExecution({
      resolve: jest.fn().mockResolvedValue({ ...runnable, ephemeral: false }),
      assertAllowed: jest
        .fn()
        .mockResolvedValueOnce({ canUseInternet: true })
        .mockResolvedValue({ canUseInternet: false }),
      getTarget: jest
        .fn()
        .mockResolvedValueOnce(stoppedTarget)
        .mockResolvedValueOnce(stoppedTarget)
        .mockResolvedValue(target),
      start: jest.fn(() => {
        startEntered.resolve();
        return startRequest.promise;
      }),
    });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Running,
    });

    const execution = service.execute({
      ...runInput(),
      targetOptions: startIfNeeded,
    });
    await startEntered.promise;
    expect(
      events.emitWhileQueued.mock.calls.map(([event]) => event.data.phase),
    ).toEqual(['checking-target', 'starting-app']);
    expect(events.transitionRun).not.toHaveBeenCalled();

    startRequest.resolve(stoppedTarget);
    await execution;
    expect(executeSteps.mock.calls[0][1].canUseInternet).toBe(false);
    expect(events.emitWhileQueued).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'run.preparing',
        data: {
          phase: 'waiting-for-android',
          profileMode: ApplicationProfileMode.Persistent,
          profileName: 'default',
        },
      }),
    );
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.anything(),
    );
  });

  it('attaches to an expected current profile without asking for a profile switch', async () => {
    const running = { ...target, profileName: 'test-profile' };
    const { service, events, assertAllowed, executeSteps, start } =
      createExecution({
        getTarget: jest.fn().mockResolvedValue(running),
      });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Running,
    });
    await service.execute({
      ...runInput(),
      targetOptions: {
        currentProfileOnly: true,
        startPolicy: AutomationRunStartPolicy.RequireRunning,
        targetProfileMode: running.profileMode,
        targetProfileName: running.profileName,
      },
    });
    expect(assertAllowed).toHaveBeenCalledWith(
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      { operation: 'attach', profileMode: undefined, profileName: undefined },
      expect.any(AbortSignal),
    );
    expect(start).not.toHaveBeenCalled();
    expect(executeSteps).toHaveBeenCalled();
  });

  it('never starts a target that stopped after authorization to attach', async () => {
    const getTarget = jest
      .fn()
      .mockResolvedValueOnce(target)
      .mockResolvedValueOnce(stoppedTarget);
    const { service, events, start, executeSteps, assertAllowed } =
      createExecution({ getTarget });

    await service.execute({ ...runInput(), targetOptions: startIfNeeded });

    expect(assertAllowed).toHaveBeenCalledWith(
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      expect.objectContaining({ operation: 'attach' }),
      expect.any(AbortSignal),
    );
    expect(start).not.toHaveBeenCalled();
    expect(executeSteps).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: expect.stringContaining('must be running'),
      }),
      undefined,
    );
  });

  it('starts the authorized current profile under the lifecycle gate without switching', async () => {
    const profile = {
      profileMode: ApplicationProfileMode.Persistent,
      profileName: 'shop',
    };
    const stopped = { ...stoppedTarget, ...profile };
    const { service, events, start, assertAllowed, executeSteps } =
      createExecution({
        getTarget: jest
          .fn()
          .mockResolvedValueOnce(stopped)
          .mockResolvedValueOnce(stopped)
          .mockResolvedValue({ ...target, ...profile }),
      });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Running,
    });
    await service.execute({
      ...runInput(),
      targetOptions: { ...startIfNeeded, currentProfileOnly: true },
    });
    expect(assertAllowed).toHaveBeenCalledWith(
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      { operation: 'start', profileName: undefined, profileMode: undefined },
      expect.any(AbortSignal),
    );
    expect(start).toHaveBeenCalledWith(
      target.id,
      { expectedProfile: profile },
      undefined,
    );
    expect(executeSteps).toHaveBeenCalled();
  });

  it('does not start a canceled target after deferred authorization resolves', async () => {
    const authorization = deferred<{
      canUseInternet: boolean;
      maxOpenApps: number;
    }>();
    const authorizationStarted = deferred<void>();
    const assertAllowed = jest.fn(() => {
      authorizationStarted.resolve();
      return authorization.promise;
    });
    const { service, events, start } = createExecution({
      getTarget: jest.fn().mockResolvedValue(stoppedTarget),
      assertAllowed,
    });
    const request = runInput();
    const cancellation = new AbortController();
    const execution = service.execute({
      ...request,
      abortSignal: cancellation.signal,
      targetOptions: startIfNeeded,
    });
    await authorizationStarted.promise;
    cancellation.abort();
    authorization.resolve({ canUseInternet: false, maxOpenApps: 1 });
    await execution;

    expect(start).not.toHaveBeenCalled();
    expect(events.transitionRun).not.toHaveBeenCalled();
  });

  it('starts an omitted default profile without a switch and rejects a different ready profile', async () => {
    const getTarget = jest
      .fn()
      .mockResolvedValueOnce(stoppedTarget)
      .mockResolvedValueOnce(stoppedTarget)
      .mockResolvedValueOnce({ ...target, profileName: 'other' });
    const { service, events, start, executeSteps, assertAllowed } =
      createExecution({
        getTarget,
        assertAllowed: jest
          .fn()
          .mockResolvedValue({ canUseInternet: true, maxOpenApps: 2 }),
      });

    await service.execute({ ...runInput(), targetOptions: startIfNeeded });

    expect(assertAllowed).toHaveBeenCalledWith(
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      { operation: 'start', profileMode: undefined, profileName: undefined },
      expect.any(AbortSignal),
    );
    expect(start).toHaveBeenCalledWith(target.id, undefined, 2);
    expect(executeSteps).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: expect.stringContaining('profile "other"'),
      }),
      undefined,
    );
  });

  it('asks for profile authorization when the default would change the stored profile', async () => {
    const assertAllowed = jest
      .fn()
      .mockRejectedValue(new Error('Switch permission required'));
    const { service, start } = createExecution({
      getTarget: jest
        .fn()
        .mockResolvedValue({ ...stoppedTarget, profileName: 'other' }),
      assertAllowed,
    });

    await service.execute({ ...runInput(), targetOptions: startIfNeeded });

    expect(assertAllowed).toHaveBeenCalledWith(
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      {
        operation: 'start',
        profileMode: ApplicationProfileMode.Persistent,
        profileName: 'default',
      },
      expect.any(AbortSignal),
    );
    expect(start).not.toHaveBeenCalled();
  });

  it('fails closed before runtime preparation when current authorization is denied', async () => {
    const assertAllowed = jest
      .fn()
      .mockRejectedValue(
        new AutomationAuthorizationError(
          'Workflow authorization was rejected.',
          'auth-request-1',
          'authorization_rejected',
          403,
        ),
      );
    const { service, start, executeSteps, events } = createExecution({
      assertAllowed,
      getTarget: jest.fn().mockResolvedValue(stoppedTarget),
    });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Failed,
    });
    await service.execute({ ...runInput(), targetOptions: startIfNeeded });
    expect(start).not.toHaveBeenCalled();
    expect(executeSteps).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Failed }),
      {
        requestId: 'auth-request-1',
        code: 'authorization_rejected',
        service: 'web',
        httpStatus: 403,
      },
    );
  });

  it('checks the API token again inside the startup reservation before acting', async () => {
    const assertAllowed = jest
      .fn()
      .mockResolvedValueOnce({ maxOpenApps: 2 })
      .mockRejectedValueOnce(
        new AutomationAuthorizationError(
          'Token revoked.',
          'auth-2',
          'authorization_rejected',
          403,
        ),
      );
    const { service, start, executeSteps, events } = createExecution({
      assertAllowed,
      getTarget: jest.fn().mockResolvedValue(stoppedTarget),
    });
    await service.execute({
      ...runInput(),
      targetOptions: {
        ...startIfNeeded,
        apiGrant: { apiTokenId: 'original-token' },
      },
    });
    expect(assertAllowed).toHaveBeenNthCalledWith(
      2,
      queuedRun.ownerUserId,
      runnable.definition,
      target.id,
      expect.objectContaining({
        apiTokenId: 'original-token',
        operation: 'start',
      }),
      expect.any(AbortSignal),
    );
    expect(start).not.toHaveBeenCalled();
    expect(executeSteps).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Failed }),
      expect.objectContaining({ code: 'authorization_rejected' }),
    );
  });

  it.each(['api token', 'webhook'])(
    'rejects a queued run when its %s is revoked during Android boot',
    async (source) => {
      const waiting = deferred<void>();
      const boot = deferred<typeof target>();
      const assertAllowed = jest
        .fn()
        .mockResolvedValue({ canUseInternet: false });
      const assertWebhookGrant = jest.fn().mockResolvedValue(undefined);
      const { service, events, executeSteps } = createExecution({
        assertAllowed,
        getTarget: jest
          .fn()
          .mockResolvedValueOnce(stoppedTarget)
          .mockResolvedValueOnce(stoppedTarget)
          .mockImplementationOnce(() => {
            waiting.resolve();
            return boot.promise;
          }),
      });
      events.transitionRun.mockResolvedValue({
        ...queuedRun,
        status: AutomationRunStatus.Running,
      });
      const execution = service.execute({
        ...runInput(),
        targetOptions: {
          ...startIfNeeded,
          ...(source === 'api token'
            ? { apiGrant: { apiTokenId: 'original-token' } }
            : { assertWebhookGrant }),
        },
      });
      await waiting.promise;
      const grant = source === 'api token' ? assertAllowed : assertWebhookGrant;
      grant.mockRejectedValue(new Error('Grant revoked during boot.'));
      boot.resolve(target);
      await execution;
      expect(assertAllowed).toHaveBeenLastCalledWith(
        queuedRun.ownerUserId,
        runnable.definition,
        target.id,
        expect.objectContaining({
          operation: 'attach',
          ...(source === 'api token'
            ? { apiTokenId: 'original-token' }
            : { webhook: true }),
        }),
        expect.any(AbortSignal),
      );
      expect(executeSteps).not.toHaveBeenCalled();
      expect(events.transitionRun).toHaveBeenCalledTimes(1);
      expect(events.transitionRun).toHaveBeenCalledWith(
        queuedRun.id,
        expect.objectContaining({ status: AutomationRunStatus.Failed }),
        undefined,
      );
    },
  );

  it('terminalizes preparation failures and cleans ephemeral definitions', async () => {
    const getTarget = jest
      .fn()
      .mockRejectedValue(new Error('target preparation failed'));
    const { service, events, ephemeral } = createExecution({
      getTarget,
    });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Failed,
      error: 'target preparation failed',
    });

    await service.execute(runInput());

    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: 'target preparation failed',
      }),
      undefined,
    );
    expect(ephemeral.delete).toHaveBeenCalledWith(runnable.entity.id);
  });

  it('stores a generic run error for an upstream failure body', async () => {
    const getTarget = jest.fn().mockRejectedValue({
      error: { message: 'Incorrect API key provided: sk-upstream' },
    });
    const { service, events } = createExecution({ getTarget });

    await service.execute(runInput());

    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: genericFailureMessage,
      }),
      undefined,
    );
  });

  it('keeps the active gauge balanced when cancellation precedes the running transition response', async () => {
    const running = {
      ...queuedRun,
      status: AutomationRunStatus.Running,
      startedAt: new Date(),
    };
    const canceled = { ...running, status: AutomationRunStatus.Canceled };
    const { service, events, metrics, ephemeral, executeSteps } =
      createExecution();
    const runningPersisted = deferred<void>();
    const releaseRunningResponse = deferred<void>();
    events.transitionRun
      .mockImplementationOnce(async () => {
        runningPersisted.resolve();
        await releaseRunningResponse.promise;
        return running;
      })
      .mockResolvedValueOnce(canceled);
    const runner = new AutomationRunnerService(
      { findMetadataByOwnerAndId: async () => running } as never,
      { ...events, enqueueRun: async () => queuedRun } as never,
      ephemeral as never,
      service,
      metrics,
      { assertEnabled: jest.fn() } as never,
      new AutomationRunAdmissionService(
        { assertEnabled: jest.fn() } as never,
        { needsOf } as never,
        {} as never,
        androidWorkflowTargets(),
        {} as never,
      ),
      new InstanceAdmissionService(),
      egressRoutesFake() as never,
      androidWorkflowTargets(),
    );
    const executionFinished = deferred<void>();
    ephemeral.delete.mockImplementation(() => executionFinished.resolve());
    const workflow = Object.assign(new Automation(), runnable.entity, {
      definitionJson: storedDefinitionJson(runnable.definition),
    });
    await runner.enqueue(workflow, AutomationRunTrigger.Manual, {
      targetDeviceId: target.id,
    });
    await runningPersisted.promise;
    await expect(
      runner.cancel(queuedRun.ownerUserId, queuedRun.id),
    ).resolves.toBe(canceled);

    const beforeRelease = await metrics.registry.metrics();
    releaseRunningResponse.resolve();
    await executionFinished.promise;
    const afterRelease = await metrics.registry.metrics();
    expect(beforeRelease).toContain('rebroid_automation_active_runs 0\n');
    expect(afterRelease).toContain('rebroid_automation_active_runs 0\n');
    expect(afterRelease).toContain(
      'rebroid_automation_runs_total{trigger="manual",outcome="canceled"} 1\n',
    );
    expect(afterRelease).toContain(
      'rebroid_automation_run_duration_seconds_count{trigger="manual",outcome="canceled"} 1\n',
    );
    expect(executeSteps).not.toHaveBeenCalled();
  });

  it('does not overwrite a cancellation that wins the terminal transition', async () => {
    const running = {
      ...queuedRun,
      status: AutomationRunStatus.Running,
      startedAt: new Date(),
      stepResultsJson: '[]',
    };
    const { service, events, ephemeral } = createExecution();
    events.transitionRun
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce(null);

    await service.execute(runInput());

    expect(events.transitionRun).toHaveBeenNthCalledWith(
      1,
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Running }),
    );
    expect(ephemeral.delete).toHaveBeenCalledWith(runnable.entity.id);
  });

  it('completes a prepared run and emits its terminal event', async () => {
    const startedAt = new Date();
    const running = {
      ...queuedRun,
      status: AutomationRunStatus.Running,
      startedAt,
      stepResultsJson: '[]',
    };
    const completed = {
      ...running,
      status: AutomationRunStatus.Success,
      completedAt: new Date(),
    };
    const { service, events, metrics, executeSteps } = createExecution();
    const stepsEntered = deferred<void>();
    const result = deferred<{ failed: boolean }>();
    executeSteps.mockImplementation(() => {
      stepsEntered.resolve();
      return result.promise;
    });
    events.transitionRun
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce(completed);

    const execution = service.execute(runInput());
    await stepsEntered.promise;
    const duringExecution = await metrics.registry.metrics();
    result.resolve({ failed: false });
    await execution;

    expect(duringExecution).toContain('rebroid_automation_active_runs 1\n');
    await expect(metrics.registry.metrics()).resolves.toContain(
      'rebroid_automation_active_runs 0\n',
    );
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Success }),
      undefined,
    );
  });

  it('restores the egress routes the run changed before it records the finish', async () => {
    const running = { ...queuedRun, status: AutomationRunStatus.Running };
    const order: string[] = [];
    const egressRoutes = egressRoutesFake();
    egressRoutes.restoreRun.mockImplementation(async (runId: string) => {
      order.push(`restore ${runId}`);
      return true;
    });
    const { service, events } = createExecution({ egressRoutes });
    events.transitionRun.mockImplementation(
      async (_id: string, patch: { status: AutomationRunStatus }) => {
        order.push(patch.status);
        return { ...running, status: patch.status };
      },
    );

    await service.execute(runInput());

    expect(order).toEqual([
      AutomationRunStatus.Running,
      `restore ${queuedRun.id}`,
      AutomationRunStatus.Success,
    ]);
  });

  it('refuses a workflow whose egress gateway was deleted before preparing the device', async () => {
    const egressRoutes = egressRoutesFake();
    egressRoutes.assertRunRoutesAvailable.mockRejectedValue(
      new ConflictException('Egress gateway "Germany" does not exist.'),
    );
    const { service, events, start, assertAllowed } = createExecution({
      egressRoutes,
      getTarget: jest.fn().mockResolvedValue(stoppedTarget),
    });

    await service.execute({
      ...runInput(),
      targetOptions: { ...startIfNeeded, inputs: { country: 'Germany' } },
    });

    expect(egressRoutes.assertRunRoutesAvailable).toHaveBeenCalledWith(
      runnable.definition,
      { country: 'Germany' },
    );
    expect(assertAllowed).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: 'Egress gateway "Germany" does not exist.',
      }),
      undefined,
    );
  });

  it('fails a queued run whose definition disappeared', async () => {
    const resolve = jest.fn().mockResolvedValue(null);
    const { service, events, ephemeral, metrics } = createExecution({
      resolve,
    });
    events.transitionRun.mockResolvedValue({
      ...queuedRun,
      status: AutomationRunStatus.Failed,
      error: 'Automation definition is no longer available.',
    });

    await service.execute(runInput());

    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Failed }),
      undefined,
    );
    expect(ephemeral.delete).toHaveBeenCalledWith(queuedRun.automationId);
    await expect(metrics.registry.metrics()).resolves.toContain(
      'rebroid_automation_runs_total{trigger="manual",outcome="failed"} 1',
    );
  });

  it.each([
    {
      label: 'failed',
      abort: false,
      stepFailed: true,
      status: AutomationRunStatus.Failed,
    },
    {
      label: 'canceled',
      abort: true,
      stepFailed: false,
      status: AutomationRunStatus.Canceled,
    },
  ])(
    'preserves the terminal outcome of a $label persisted run',
    async (scenario) => {
      const controller = new AbortController();
      const running = {
        ...queuedRun,
        status: AutomationRunStatus.Running,
        startedAt: new Date(),
        stepResultsJson: '[]',
      };
      const completed = { ...running, status: scenario.status };
      const resolve = jest.fn().mockResolvedValue({
        ...runnable,
        ephemeral: false,
      });
      const executeSteps = jest.fn(
        async (
          _steps: unknown,
          _state: unknown,
          _run: unknown,
          options: { abortSignal: AbortSignal },
        ) => {
          if (scenario.abort) controller.abort();
          expect(options.abortSignal.aborted).toBe(scenario.abort);
          return { failed: scenario.stepFailed };
        },
      );
      const { service, events } = createExecution({
        resolve,
        executeSteps,
      });
      events.transitionRun
        .mockResolvedValueOnce(running)
        .mockResolvedValueOnce(completed);

      await service.execute({
        ...runInput(),
        abortSignal: controller.signal,
      });

      if (scenario.abort) {
        // The command-facing runner owns cancellation after its drain completes.
        expect(events.transitionRun).toHaveBeenCalledTimes(1);
      } else {
        expect(events.transitionRun).toHaveBeenCalledWith(
          queuedRun.id,
          expect.objectContaining({ status: scenario.status }),
          undefined,
        );
      }
    },
  );
});

describe('AutomationRunExecutionService with an offline remembered device', () => {
  it('connects it for the run, binds the run to the attachment and disconnects it afterwards', async () => {
    const externalRun = {
      ...queuedRun,
      targetDeviceId: 'phone',
      targetKind: 'external',
      targetAttachmentId: null,
      trigger: AutomationRunTrigger.Schedule,
    };
    const offline = {
      id: 'phone',
      kind: 'external',
      ownerUserId: queuedRun.ownerUserId,
      attachmentId: null,
      unattendedConnect: true,
    };
    const getAutomationDevice = jest
      .fn()
      .mockResolvedValueOnce(offline)
      .mockResolvedValue({ ...offline, attachmentId: 'connected' });
    const connectExternalUnattended = jest
      .fn()
      .mockResolvedValue({ attachmentId: 'connected', connected: true });
    const releaseExternalUnattended = jest.fn().mockResolvedValue(undefined);
    const assertAllowed = jest.fn().mockResolvedValue({
      canUseInternet: false,
      maxOpenApps: 2,
      maxSessionSeconds: 600,
    });
    const executeSteps = jest.fn().mockResolvedValue({ failed: false });
    const events = {
      transitionRun: jest.fn().mockResolvedValue({
        ...externalRun,
        status: AutomationRunStatus.Running,
      }),
      emitWhileQueued: jest.fn(),
    };
    const service = new AutomationRunExecutionService(
      { findById: jest.fn().mockResolvedValue(externalRun) } as never,
      events as never,
      { resolve: jest.fn().mockResolvedValue(runnable) } as never,
      { executeSteps } as never,
      androidWorkflowTargets({
        getAutomationDevice,
        connectExternalUnattended,
        releaseExternalUnattended,
        captureAutomationTarget: async (app: typeof offline) => app,
        withAutomationTarget: async (
          app: typeof offline,
          _signal: AbortSignal,
          operation: (device: typeof offline) => Promise<unknown>,
        ) => operation(app),
      }),
      { delete: jest.fn() } as never,
      new MetricsService(),
      { assertEnabled: jest.fn() } as never,
      egressRoutesFake() as never,
      { assertAllowed } as never,
      { needsOf } as never,
    );

    await service.execute(runInput());

    expect(assertAllowed.mock.calls.map(([, , , target]) => target)).toEqual([
      { operation: 'connect' },
      { operation: 'attach', attachmentId: 'connected' },
      { operation: 'attach', attachmentId: 'connected' },
    ]);
    expect(connectExternalUnattended).toHaveBeenCalledWith(
      'phone',
      queuedRun.ownerUserId,
      { maxOpenDevices: 2, maxSessionSeconds: 600 },
      expect.any(AbortSignal),
    );
    expect(events.transitionRun).toHaveBeenNthCalledWith(
      1,
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Running,
        targetAttachmentId: 'connected',
      }),
    );
    expect(executeSteps).toHaveBeenCalled();
    expect(releaseExternalUnattended).toHaveBeenCalledWith(
      'phone',
      'connected',
    );
    // The run still reserves the device while it disconnects.
    expect(releaseExternalUnattended.mock.invocationCallOrder[0]).toBeLessThan(
      events.transitionRun.mock.invocationCallOrder[1],
    );
    expect(events.transitionRun).toHaveBeenLastCalledWith(
      queuedRun.id,
      expect.objectContaining({ status: AutomationRunStatus.Success }),
      undefined,
    );
  });

  it('fails without connecting a device the owner has not let workflows connect', async () => {
    const connectExternalUnattended = jest.fn();
    const events = { transitionRun: jest.fn(), emitWhileQueued: jest.fn() };
    const service = new AutomationRunExecutionService(
      {
        findById: jest.fn().mockResolvedValue({
          ...queuedRun,
          targetDeviceId: 'phone',
          targetKind: 'external',
          targetAttachmentId: null,
        }),
      } as never,
      events as never,
      { resolve: jest.fn().mockResolvedValue(runnable) } as never,
      { executeSteps: jest.fn() } as never,
      androidWorkflowTargets({
        getAutomationDevice: jest.fn().mockResolvedValue({
          id: 'phone',
          kind: 'external',
          ownerUserId: queuedRun.ownerUserId,
          attachmentId: null,
          unattendedConnect: false,
        }),
        connectExternalUnattended,
      }),
      { delete: jest.fn() } as never,
      new MetricsService(),
      { assertEnabled: jest.fn() } as never,
      egressRoutesFake() as never,
      { assertAllowed: jest.fn() } as never,
      { needsOf } as never,
    );

    await service.execute(runInput());

    expect(connectExternalUnattended).not.toHaveBeenCalled();
    expect(events.transitionRun).toHaveBeenCalledWith(
      queuedRun.id,
      expect.objectContaining({
        status: AutomationRunStatus.Failed,
        error: expect.stringContaining('offline'),
      }),
      undefined,
    );
  });
});
