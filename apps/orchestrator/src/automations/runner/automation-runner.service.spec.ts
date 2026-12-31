import { describe, it, expect, vi } from 'vitest';
import { shortenDelays } from '../../../../../test/shorten-timers';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { ConflictException, Logger } from '@nestjs/common';
import { MetricsService } from '../../metrics/metrics.service';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunTargetConflictError } from '../persistence/automation-run-events.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunAdmissionService } from './automation-run-admission.service';
import { AutomationRunExecutionService } from './automation-run-execution.service';
import { AutomationRunnerService } from './automation-runner.service';
import { EphemeralAutomationRegistryService } from './ephemeral-automation-registry.service';
import { needsOf } from '../testing/command-registry';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';

const machine = { key: 'machine', type: 'android', required: true };

const run = {
  id: 'run-1',
  automationId: 'automation-1',
  ownerUserId: 'owner-1',
  targetDeviceId: 'app-1',
  trigger: AutomationRunTrigger.Manual,
  status: AutomationRunStatus.Running,
  startedAt: new Date(),
};

const activeTargetConflict = new AutomationRunTargetConflictError();

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
};

const createService = (
  overrides: {
    runs?: object;
    events?: object;
    ephemeral?: object;
    execution?: object;
    devices?: object;
    commands?: object;
    workflows?: object;
    features?: object;
    admission?: InstanceAdmissionService;
    egressRoutes?: object;
  } = {},
) => {
  const egressRoutes = {
    restoreRun: vi.fn().mockResolvedValue(true),
    restorePending: vi.fn().mockResolvedValue(true),
    ...overrides.egressRoutes,
  };
  const runs = {
    listAllActive: vi.fn().mockResolvedValue([]),
    ...overrides.runs,
  } as unknown as AutomationRunsRepository;
  const events = {
    enqueueRun: vi
      .fn()
      .mockResolvedValue({ ...run, status: AutomationRunStatus.Queued }),
    transitionRun: vi.fn(),
    ...overrides.events,
  } as unknown as AutomationRunEventBus;
  const ephemeral = {
    delete: vi.fn(),
    ...overrides.ephemeral,
  } as unknown as EphemeralAutomationRegistryService;
  const execution = {
    execute: vi.fn().mockResolvedValue(undefined),
    ...overrides.execution,
  } as unknown as AutomationRunExecutionService;
  const features = (overrides.features ?? {
    assertEnabled: vi.fn(),
  }) as never;
  const targets = androidWorkflowTargets(
    overrides.devices,
    overrides.features as never,
  );
  return {
    runs,
    events,
    ephemeral,
    execution,
    egressRoutes,
    service: new AutomationRunnerService(
      runs,
      events,
      ephemeral,
      execution,
      new MetricsService(),
      features,
      new AutomationRunAdmissionService(
        features,
        { needsOf, ...overrides.commands } as never,
        (overrides.workflows ?? {}) as never,
        targets,
        {} as never,
      ),
      overrides.admission ?? new InstanceAdmissionService(),
      egressRoutes as never,
      targets,
    ),
  };
};

describe('AutomationRunnerService', () => {
  it('marks a run of unsaved editor changes as a draft and runs the draft', async () => {
    const saved = {
      spec: { steps: [{ id: 'saved', uses: 'flow.log', with: {} }] },
    };
    const draftDefinition = {
      spec: {
        inputs: [machine],
        steps: [{ id: 'draft', uses: 'flow.log', with: {} }],
      },
    } as never;
    const automation = {
      id: 'w',
      ownerUserId: 'owner',
      definitionJson: storedDefinitionJson(saved),
    } as never;
    const { service, events, execution } = createService({
      commands: { normalizeInput: vi.fn((_, input: unknown) => input) },
    });
    await service.enqueue(automation, AutomationRunTrigger.Manual, {
      targetDeviceId: 'target',
      draftDefinition,
    });
    expect(events.enqueueRun).toHaveBeenCalledWith(
      expect.objectContaining({ draft: true }),
      undefined,
    );
    expect(execution.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        capturedWorkflow: expect.objectContaining({
          definition: draftDefinition,
        }),
      }),
    );

    vi.mocked(events.enqueueRun).mockClear();
    await service.enqueue(automation, AutomationRunTrigger.Manual, {
      targetDeviceId: 'target',
    });
    expect(vi.mocked(events.enqueueRun).mock.calls[0][0]).not.toHaveProperty(
      'draft',
    );
  });

  it('validates bound values before reserving a device and keeps submitted inputs out of the stored run', async () => {
    const definitionJson = storedDefinitionJson({
      spec: {
        inputs: [{ key: 'marker', type: 'secret', required: true }],
        steps: [
          {
            id: 'presence',
            uses: 'android.assertTextExists',
            with: { text: { $input: 'marker' } },
          },
        ],
      },
    });
    const automation = {
      id: 'w',
      ownerUserId: 'owner',
      definitionJson,
    } as never;
    const value = 'private test marker';
    const normalizeInput = vi.fn().mockImplementationOnce(() => {
      throw new Error(value);
    });
    const { service, events, execution } = createService({
      commands: { normalizeInput },
    });
    const runOptions = { targetDeviceId: 'target', inputs: { marker: value } };
    await expect(
      service.enqueue(automation, AutomationRunTrigger.Manual, runOptions),
    ).rejects.toThrow('The inputs for workflow step "presence" are invalid.');
    expect(events.enqueueRun).not.toHaveBeenCalled();
    await service.enqueue(automation, AutomationRunTrigger.Manual, runOptions);
    expect(normalizeInput).toHaveBeenLastCalledWith(
      'android.assertTextExists',
      { text: value },
      [],
    );
    expect(
      JSON.stringify(vi.mocked(events.enqueueRun).mock.calls),
    ).not.toContain(value);
    expect(execution.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        targetOptions: expect.objectContaining({ inputs: runOptions.inputs }),
        capturedWorkflow: expect.objectContaining({
          definition: JSON.parse(definitionJson),
        }),
      }),
    );
  });

  it.each([
    ['an AI step', { uses: 'ai.run', with: { prompt: 'Open settings' } }],
    [
      'an AI vision model',
      { uses: 'screen.findText', with: { text: 'OK', visionProviderId: 'p' } },
    ],
  ])(
    'refuses a workflow with %s while AI is off, before reserving a device',
    async (_kind, step) => {
      const assertEnabled = vi.fn((feature: string) => {
        if (feature === 'feature.ai') throw new Error('AI is turned off.');
      });
      const { service, events } = createService({
        features: { assertEnabled },
      });
      const automation = {
        id: 'w',
        ownerUserId: 'owner',
        definitionJson: storedDefinitionJson({
          spec: {
            steps: [
              { id: 'launch', uses: 'android.launchApp', with: {} },
              {
                id: 'branch',
                type: 'condition',
                condition: {},
                then: [{ id: 'nested', ...step }],
              },
            ],
          },
        }),
      } as never;
      await expect(
        service.enqueue(automation, AutomationRunTrigger.Schedule, {
          targetDeviceId: 'target',
        }),
      ).rejects.toThrow('AI is turned off.');
      expect(events.enqueueRun).not.toHaveBeenCalled();
    },
  );

  it('recovers the accepted run on a shortcut retry without dispatching it twice', async () => {
    const shortcutInvocation = {
      shortcutId: 'shortcut',
      shortcutRevision: 3,
      invocationKey: 'key',
    };
    const automation = {
      id: run.automationId,
      ownerUserId: run.ownerUserId,
      definitionJson: storedDefinitionJson({
        spec: {
          steps: [],
          inputs: [{ key: 'token', type: 'secret', required: true }],
        },
      }),
    } as never;
    const accepted = { ...run, ...shortcutInvocation };
    const { service, execution, events } = createService({
      runs: { findShortcutInvocation: vi.fn().mockResolvedValue(accepted) },
      events: {
        enqueueRun: vi
          .fn()
          .mockResolvedValueOnce(accepted)
          .mockRejectedValue(activeTargetConflict),
      },
    });
    const launch = (revision: number) =>
      service.enqueue(automation, AutomationRunTrigger.Manual, {
        targetDeviceId: run.targetDeviceId,
        inputs: { token: 'only for this launch' },
        shortcutInvocation: {
          ...shortcutInvocation,
          shortcutRevision: revision,
        },
      });
    await expect(launch(3)).resolves.toBe(accepted);
    await expect(launch(3)).resolves.toBe(accepted);
    await expect(launch(4)).rejects.toThrow('different shortcut');
    expect(execution.execute).toHaveBeenCalledTimes(1);
    expect(
      JSON.stringify(vi.mocked(events.enqueueRun).mock.calls),
    ).not.toContain('only for this launch');
  });
  it.each(['android.adbShell', 'android.pullFile'])(
    'rejects a nested external %s before reservation',
    async (uses) => {
      const definition = {
        apiVersion: 'rebroid.io/automation/v3',
        kind: 'Automation',
        metadata: { name: 'nested unsupported step' },
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [
            {
              id: 'inspect',
              type: 'condition',
              then: [{ id: 'restricted', uses, with: {} }],
            },
          ],
        },
      } as never;
      const runnable = {
        definition,
        ephemeral: true,
        entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
      };
      const { service, events } = createService({
        ephemeral: { create: vi.fn().mockReturnValue(runnable) },
        devices: {
          getAutomationDevice: vi
            .fn()
            .mockResolvedValue({ kind: 'external', ownerUserId: 'owner-1' }),
        },
      });
      await expect(
        service.enqueueEphemeral(
          'owner-1',
          definition,
          AutomationRunTrigger.Manual,
          {
            targetDeviceId: 'phone',
          },
        ),
      ).rejects.toThrow(uses);
      expect(events.enqueueRun).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['feature.android', 'managed'],
    ['feature.external-devices', 'external'],
  ])(
    'refuses a run while %s is off, before reserving its %s device',
    async (off, kind) => {
      const features = {
        assertEnabled: vi.fn((feature: string) => {
          if (feature === off) throw new Error(`${feature} is off.`);
        }),
      };
      const { service, events } = createService({
        features,
        devices: {
          getAutomationDevice: vi
            .fn()
            .mockResolvedValue({ kind, ownerUserId: 'owner-1' }),
        },
      });
      await expect(
        service.enqueue(
          {
            id: 'w',
            ownerUserId: 'owner-1',
            definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
          } as never,
          AutomationRunTrigger.Manual,
          { targetDeviceId: 'phone' },
        ),
      ).rejects.toThrow(`${off} is off.`);
      expect(events.enqueueRun).not.toHaveBeenCalled();
    },
  );

  it('refuses workflow and AI runs with the restore conflict once admission closes', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    };
    const admission = new InstanceAdmissionService();
    const create = vi.fn();
    const { service, events } = createService({
      admission,
      ephemeral: { create },
    });
    await admission.close();
    const restoreConflict = expect.objectContaining({
      response: expect.objectContaining({ code: 'restore_in_progress' }),
    });

    for (const trigger of [
      AutomationRunTrigger.Manual,
      AutomationRunTrigger.Api,
      AutomationRunTrigger.Schedule,
    ]) {
      await expect(
        service.enqueue(
          {
            id: 'w',
            ownerUserId: 'owner-1',
            definitionJson: storedDefinitionJson(definition),
          } as never,
          trigger,
          { targetDeviceId: 'phone' },
        ),
      ).rejects.toEqual(restoreConflict);
    }
    await expect(
      service.enqueueEphemeral(
        'owner-1',
        definition as never,
        AutomationRunTrigger.Manual,
        { targetDeviceId: 'phone' },
      ),
    ).rejects.toEqual(restoreConflict);

    expect(create).not.toHaveBeenCalled();
    expect(events.enqueueRun).not.toHaveBeenCalled();
  });

  it('keeps an enqueued run admitted until its execution finishes, so a restore waits for it', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    };
    const admission = new InstanceAdmissionService();
    const execution = deferred();
    const { service } = createService({
      admission,
      execution: { execute: vi.fn(() => execution.promise) },
    });
    await service.enqueue(
      {
        id: 'w',
        name: 'Open settings',
        ownerUserId: 'owner-1',
        definitionJson: storedDefinitionJson(definition),
      } as never,
      AutomationRunTrigger.Manual,
      { targetDeviceId: 'phone' },
    );

    await expect(admission.close({ timeoutMs: 10 })).rejects.toMatchObject({
      pending: [`workflow run ${run.id} (Open settings)`],
    });

    execution.resolve();
    admission.reopen();
    await expect(
      admission.close({ timeoutMs: 1_000 }),
    ).resolves.toBeUndefined();
  });

  it('requires a target before reserving a run', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    } as never;
    const runnable = {
      definition,
      ephemeral: true,
      entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
    };
    const { service } = createService({
      ephemeral: { create: vi.fn().mockReturnValue(runnable) },
    });

    await expect(
      service.enqueueEphemeral(
        'owner-1',
        definition,
        AutomationRunTrigger.Manual,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reports a target reservation conflict to the caller', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    } as never;
    const runnable = {
      definition,
      ephemeral: true,
      entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
    };
    const { service, ephemeral } = createService({
      events: {
        enqueueRun: vi.fn().mockRejectedValue(activeTargetConflict),
      },
      ephemeral: {
        create: vi.fn().mockReturnValue(runnable),
        delete: vi.fn(),
      },
    });

    await expect(
      service.enqueueEphemeral(
        'owner-1',
        definition,
        AutomationRunTrigger.Manual,
        { targetDeviceId: 'app-1' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ephemeral.delete).toHaveBeenCalledWith('ephemeral-1');
  });

  it('preserves an event sequence error from the admission transaction', async () => {
    const error = Object.assign(
      new Error(
        'UNIQUE constraint failed: automation_run_events.runId, automation_run_events.sequence',
      ),
      { code: 'SQLITE_CONSTRAINT_UNIQUE' },
    );
    const { service, execution } = createService({
      events: { enqueueRun: vi.fn().mockRejectedValue(error) },
    });
    const automation = {
      ...run,
      definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
    } as never;

    await expect(
      service.enqueue(automation, AutomationRunTrigger.Manual, {
        targetDeviceId: run.targetDeviceId,
      }),
    ).rejects.toBe(error);
    expect(execution.execute).not.toHaveBeenCalled();
  });

  it('records the ad hoc prompt before dispatching an ephemeral run', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    } as never;
    const runnable = {
      definition,
      ephemeral: true,
      entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
    };
    const queued = {
      ...run,
      automationId: runnable.entity.id,
      status: AutomationRunStatus.Queued,
      startedAt: null,
    };
    const { service, events, execution } = createService({
      events: { enqueueRun: vi.fn().mockResolvedValue(queued) },
      ephemeral: {
        create: vi.fn().mockReturnValue(runnable),
        delete: vi.fn(),
      },
    });

    await expect(
      service.enqueueEphemeral(
        'owner-1',
        definition,
        AutomationRunTrigger.Manual,
        { targetDeviceId: 'app-1' },
        { prompt: 'Open settings', clientMessageId: 'turn-1' },
      ),
    ).resolves.toBe(queued);
    await Promise.resolve();

    expect(events.enqueueRun).toHaveBeenCalledWith(
      expect.objectContaining({ automationId: 'ephemeral-1' }),
      { prompt: 'Open settings', clientMessageId: 'turn-1' },
    );
    expect(
      vi.mocked(events.enqueueRun).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(execution.execute).mock.invocationCallOrder[0]);
    expect(execution.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: queued.id,
        automationId: runnable.entity.id,
      }),
    );
  });

  it.each([AutomationRunTrigger.Api, AutomationRunTrigger.Schedule])(
    'requires interactive approval for AI shell before admitting a %s run',
    async (trigger) => {
      const { service, events } = createService();
      const automation = {
        ...run,
        definitionJson: storedDefinitionJson({
          spec: {
            steps: [
              {
                id: 'agent',
                uses: 'ai.run',
                with: { rawShellPolicy: 'allowlisted' },
              },
            ],
          },
        }),
      } as never;
      await expect(service.enqueue(automation, trigger)).rejects.toThrow(
        'Raw AI shell access requires an interactive run.',
      );
      expect(events.enqueueRun).not.toHaveBeenCalled();
    },
  );

  it.each([
    { inputs: [], captured: false },
    { inputs: [{ key: 'title', type: 'text' }], captured: true },
  ])(
    'runs a workflow from a captured copy only when it has values: $captured',
    async ({ inputs, captured }) => {
      const { service, execution } = createService();
      await service.enqueue(
        {
          ...run,
          definitionJson: storedDefinitionJson({
            spec: { inputs: [machine, ...inputs] },
          }),
        } as never,
        AutomationRunTrigger.Manual,
        { targetDeviceId: 'app-1' },
      );
      const [[{ capturedWorkflow, targetOptions }]] = vi.mocked(
        execution.execute,
      ).mock.calls;
      expect(Boolean(capturedWorkflow)).toBe(captured);
      expect(targetOptions.inputs).toEqual(captured ? {} : undefined);
    },
  );

  it('enqueues persisted definitions and propagates unrelated storage errors', async () => {
    const automation = {
      ...run,
      definitionJson: storedDefinitionJson({
        metadata: { name: 'test' },
        spec: { inputs: [machine], steps: [] },
      }),
    };
    const queued = { ...run, status: AutomationRunStatus.Queued };
    const success = createService({
      events: { enqueueRun: vi.fn().mockResolvedValue(queued) },
    });
    await expect(
      success.service.enqueue(
        automation as never,
        AutomationRunTrigger.Manual,
        {
          targetDeviceId: 'app-1',
        },
      ),
    ).resolves.toBe(queued);

    const failure = createService({
      events: {
        enqueueRun: vi.fn().mockRejectedValue(new Error('database offline')),
      },
    });
    await expect(
      failure.service.enqueue(
        automation as never,
        AutomationRunTrigger.Manual,
        {
          targetDeviceId: 'app-1',
        },
      ),
    ).rejects.toThrow('database offline');
  });

  it('never dispatches when the admission transaction fails', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    } as never;
    const runnable = {
      definition,
      ephemeral: true,
      entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
    };
    const { service, ephemeral, execution, events } = createService({
      events: { enqueueRun: vi.fn().mockRejectedValue('event failed') },
      ephemeral: {
        create: vi.fn().mockReturnValue(runnable),
        delete: vi.fn(),
      },
    });

    await expect(
      service.enqueueEphemeral(
        'owner-1',
        definition,
        AutomationRunTrigger.Manual,
        { targetDeviceId: 'app-1' },
      ),
    ).rejects.toBe('event failed');
    expect(events.transitionRun).not.toHaveBeenCalled();
    expect(execution.execute).not.toHaveBeenCalled();
    expect(ephemeral.delete).toHaveBeenCalledWith(runnable.entity.id);
  });

  it('guards cancellation and returns terminal runs unchanged', async () => {
    const canceled = {
      ...run,
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
    };
    const transition = vi.fn().mockResolvedValue(canceled);
    const findMetadataByOwnerAndId = vi
      .fn()
      .mockResolvedValueOnce(run)
      .mockResolvedValueOnce(canceled);
    const { service, events } = createService({
      runs: { findMetadataByOwnerAndId },
      events: { transitionRun: transition },
    });

    await expect(service.cancel('owner-1', 'run-1')).resolves.toBe(canceled);
    expect(events.transitionRun).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({ status: AutomationRunStatus.Canceled }),
    );

    await expect(service.cancel('owner-1', 'run-1')).resolves.toBe(canceled);
    expect(transition).toHaveBeenCalledTimes(1);
  });

  it('drains admitted target work before cancellation and retries a failed cancellation write', async () => {
    const automation = {
      ...run,
      definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
    } as never;
    const queued = { ...run, status: AutomationRunStatus.Queued };
    let reserved: typeof queued | undefined;
    const startEntered = deferred();
    const startResponse = deferred();
    const abortReceived = deferred();
    const transition = vi
      .fn()
      .mockRejectedValueOnce(new Error('SQLite write failed'))
      .mockImplementation(() => {
        reserved = undefined;
        return { ...queued, status: AutomationRunStatus.Canceled };
      });
    const execute = vi.fn(
      async (
        input: Parameters<AutomationRunExecutionService['execute']>[0],
      ) => {
        input.abortSignal.addEventListener(
          'abort',
          () => abortReceived.resolve(),
          { once: true },
        );
        await input.admitTargetWork(() => {
          startEntered.resolve();
          return startResponse.promise;
        });
      },
    );
    const { service } = createService({
      runs: { findMetadataByOwnerAndId: vi.fn(() => reserved) },
      events: {
        transitionRun: transition,
        enqueueRun: vi.fn(() => {
          if (reserved) throw activeTargetConflict;
          reserved = queued;
          return queued;
        }),
      },
      execution: { execute },
    });
    const enqueue = () =>
      service.enqueue(automation, AutomationRunTrigger.Manual, {
        targetDeviceId: queued.targetDeviceId,
      });
    await enqueue();
    await startEntered.promise;

    const cancellation = service.cancel(queued.ownerUserId, queued.id);
    await abortReceived.promise;

    expect(transition).not.toHaveBeenCalled();
    await expect(enqueue()).rejects.toThrow('already active');
    startResponse.resolve();
    await expect(cancellation).resolves.toMatchObject({
      status: AutomationRunStatus.Canceled,
    });
    expect(transition).toHaveBeenCalledTimes(2);
  });

  it('recovers cancellation after the request fails without another Cancel request', async () => {
    shortenDelays();
    const error = new Error('SQLite write failed');
    const recovered = deferred();
    const canceled = { ...run, status: AutomationRunStatus.Canceled };
    const transitionRun = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(error)
      .mockImplementation(async () => {
        recovered.resolve();
        return canceled;
      });
    const { service } = createService({
      runs: { findMetadataByOwnerAndId: vi.fn().mockResolvedValue(run) },
      events: { transitionRun },
    });
    const warned = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const request = service.cancel(run.ownerUserId, run.id);
      const concurrent = service.cancel(run.ownerUserId, run.id);
      await Promise.all([
        expect(request).rejects.toBe(error),
        expect(concurrent).rejects.toBe(error),
      ]);
      expect(transitionRun).toHaveBeenCalledTimes(3);

      await recovered.promise;
      expect(transitionRun).toHaveBeenCalledTimes(4);
      expect(transitionRun).toHaveBeenLastCalledWith(
        run.id,
        expect.objectContaining({ status: AutomationRunStatus.Canceled }),
      );
    } finally {
      warned.mockRestore();
      service.onModuleDestroy();
    }
  });

  it('shares a cancellation signal with dispatch while the queued event is still publishing', async () => {
    const automation = {
      ...run,
      definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
    } as never;
    const queued = { ...run, status: AutomationRunStatus.Queued };
    const queuedEventEntered = deferred();
    const queuedEventFinished = deferred();
    const cancelEntered = deferred();
    const cancelFinished = deferred();
    const { service, execution } = createService({
      runs: {
        findMetadataByOwnerAndId: vi.fn().mockResolvedValue(queued),
      },
      events: {
        transitionRun: vi.fn(async () => {
          cancelEntered.resolve();
          await cancelFinished.promise;
          return { ...queued, status: AutomationRunStatus.Canceled };
        }),
        enqueueRun: vi.fn(async () => {
          queuedEventEntered.resolve();
          await queuedEventFinished.promise;
          return queued;
        }),
      },
    });
    const enqueued = service.enqueue(automation, AutomationRunTrigger.Manual, {
      targetDeviceId: queued.targetDeviceId,
    });
    await queuedEventEntered.promise;

    const cancellation = service.cancel(queued.ownerUserId, queued.id);
    await cancelEntered.promise;
    queuedEventFinished.resolve();
    await enqueued;

    expect(execution.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        abortSignal: expect.objectContaining({ aborted: true }),
      }),
    );
    cancelFinished.resolve();
    await cancellation;
  });

  it('handles missing runs and cancellation transition races', async () => {
    const missing = createService({
      runs: { findMetadataByOwnerAndId: vi.fn().mockResolvedValue(null) },
    });
    await expect(missing.service.cancel('owner-1', 'missing')).rejects.toThrow(
      'was not found',
    );

    const findMetadataByOwnerAndId = vi
      .fn()
      .mockResolvedValueOnce(run)
      .mockResolvedValueOnce(null);
    const raced = createService({
      runs: { findMetadataByOwnerAndId },
      events: { transitionRun: vi.fn().mockResolvedValue(null) },
    });
    await expect(raced.service.cancel('owner-1', run.id)).resolves.toBe(run);
  });

  it('contains rejected execution dispatches', async () => {
    const definition = {
      metadata: { name: 'test' },
      spec: { inputs: [machine], steps: [] },
    } as never;
    const runnable = {
      definition,
      ephemeral: true,
      entity: { id: 'ephemeral-1', ownerUserId: 'owner-1' },
    };
    const queued = {
      ...run,
      status: AutomationRunStatus.Queued,
      startedAt: null,
    };
    const { service, execution } = createService({
      events: { enqueueRun: vi.fn().mockResolvedValue(queued) },
      ephemeral: { create: vi.fn().mockReturnValue(runnable) },
      execution: { execute: vi.fn().mockRejectedValue('dispatch failed') },
    });

    await service.enqueueEphemeral(
      'owner-1',
      definition,
      AutomationRunTrigger.Manual,
      { targetDeviceId: 'app-1' },
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(execution.execute).toHaveBeenCalled();
  });

  it('restores egress routes after admitted work settles and before the cancellation is written', async () => {
    const automation = {
      ...run,
      definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
    } as never;
    const queued = { ...run, status: AutomationRunStatus.Queued };
    const order: string[] = [];
    const switchEntered = deferred();
    const switchResponse = deferred();
    const execute = vi.fn(
      async (
        input: Parameters<AutomationRunExecutionService['execute']>[0],
      ) => {
        await input.admitTargetWork(async () => {
          switchEntered.resolve();
          await switchResponse.promise;
          order.push('switch settled');
        });
      },
    );
    const { service } = createService({
      runs: { findMetadataByOwnerAndId: vi.fn(() => queued) },
      events: {
        enqueueRun: vi.fn(() => queued),
        transitionRun: vi.fn(async () => {
          order.push('canceled');
          return { ...queued, status: AutomationRunStatus.Canceled };
        }),
      },
      execution: { execute },
      egressRoutes: {
        restoreRun: vi.fn(async () => {
          order.push('restore');
          return true;
        }),
      },
    });
    await service.enqueue(automation, AutomationRunTrigger.Manual, {
      targetDeviceId: queued.targetDeviceId,
    });
    await switchEntered.promise;

    const cancellation = service.cancel(queued.ownerUserId, queued.id);
    switchResponse.resolve();
    await cancellation;

    expect(order).toEqual(['switch settled', 'restore', 'canceled']);
  });

  it('restores egress routes of interrupted runs before terminalizing them, then pending ones', async () => {
    const order: string[] = [];
    const { service } = createService({
      runs: { listAllActive: vi.fn().mockResolvedValue([run]) },
      events: {
        transitionRun: vi.fn(async () => {
          order.push('failed');
          return { ...run, status: AutomationRunStatus.Failed };
        }),
      },
      egressRoutes: {
        restoreRun: vi.fn(async (id: string) => {
          order.push(`restore ${id}`);
          return true;
        }),
        restorePending: vi.fn(async () => {
          order.push('restore pending');
          return true;
        }),
      },
    });

    await service.onApplicationBootstrap();

    expect(order).toEqual([`restore ${run.id}`, 'failed', 'restore pending']);
  });

  it('terminalizes active runs during startup recovery', async () => {
    const failed = {
      ...run,
      status: AutomationRunStatus.Failed,
      error: 'Automation stopped because the orchestrator restarted.',
    };
    const transition = vi.fn().mockResolvedValue(failed);
    const { service, events } = createService({
      runs: {
        listAllActive: vi.fn().mockResolvedValue([run]),
      },
      events: { transitionRun: transition },
    });

    await service.onApplicationBootstrap();

    expect(events.transitionRun).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({ status: AutomationRunStatus.Failed }),
    );
  });
});
