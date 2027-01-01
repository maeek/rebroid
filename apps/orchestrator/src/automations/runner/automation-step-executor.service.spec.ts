import { describe, it, expect, vi, type Mock } from 'vitest';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandContext } from '../commands/automation-command.types';
import { needsOf } from '../testing/command-registry';
import { noChildRuns, unusedManagement } from '../testing/run-management';
import { privateStepTexts } from '../commands/private-step-texts';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import type { AutomationScreenObservation } from '../vision/automation-vision.types';
import { AutomationStepExecutorService } from './automation-step-executor.service';
import type { AndroidAppsAutomationPort } from '../../android-apps/contracts/android-apps-automation.port';
import { androidWorkflowTarget } from '../../android-apps/workflows/android-workflow-target';
import type { AutomationExecutionState } from './automation-runner-execution.types';
import { AutomationVisionCaptureService } from '../vision/automation-vision-capture.service';
import { AutomationVisionFusionService } from '../vision/automation-vision-fusion.service';
import { AutomationVisionService } from '../vision/automation-vision.service';
import { VisionAutomationCommandsService } from '../commands/vision-automation-commands.service';

const withAutomationTarget: AndroidAppsAutomationPort['withAutomationTarget'] =
  (app, _signal, operation) => operation(app);
const stepOptions = {
  abortSignal: new AbortController().signal,
  path: 'steps',
  admitTargetWork: <T>(operation: () => Promise<T>) => operation(),
};

const createService = ({
  registryExecute = vi.fn(),
  recordActionStarted = vi.fn().mockResolvedValue(true),
  recordActionCompleted = vi.fn().mockResolvedValue(true),
  recordStepFailed = vi.fn().mockResolvedValue(true),
  recordControlCompleted = vi.fn().mockResolvedValue(true),
  recordControlStarted = vi.fn().mockResolvedValue(true),
  ocrExchangeRecorder = vi.fn(),
  evaluate = vi.fn(),
  resolveValueRef = vi.fn(),
} = {}) => {
  const service = new AutomationStepExecutorService(
    { execute: registryExecute, needsOf } as never,
    {} as never,
    {
      recordActionStarted,
      recordActionCompleted,
      recordStepFailed,
      recordControlCompleted,
      recordControlStarted,
      ocrExchangeRecorder,
    } as never,
    { evaluate, resolveValueRef } as never,
    {} as never,
    {} as never,
  );

  return {
    service,
    registryExecute,
    recordActionStarted,
    recordActionCompleted,
    recordStepFailed,
    recordControlCompleted,
  };
};

const device = {
  id: 'app-1',
  name: 'Demo',
  containerStartedAt: '2026-11-12T10:00:00Z',
};

const createState = ({
  withAutomationTarget: withTarget = withAutomationTarget,
  adb = {},
} = {}): AutomationExecutionState => ({
  target: androidWorkflowTarget(
    {
      withAutomationTarget: withTarget,
      automationAdapters: () =>
        ({ adb, display: {}, networkPolicy: {} }) as never,
      connectedDeviceAdapters: () => ({ adb, display: {} }) as never,
    },
    {
      target: device as never,
      canUseInternet: false,
      authorizeTarget: async () => ({ canUseInternet: false }),
    },
  ),
  canUseInternet: false,
  runId: 'run-1',
  trigger: AutomationRunTrigger.Manual,
  targetProfileMode: null,
  targetProfileName: null,
  runValues: { startedAt: new Date(), target: null },
  outputsByStepId: new Map(),
  management: unusedManagement(),
  ...noChildRuns,
});

const createRun = (automationId?: string) =>
  ({
    id: 'run-1',
    ownerUserId: 'user-1',
    automationId,
  }) as never;

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('AutomationStepExecutorService', () => {
  describe('step outcomes', () => {
    const failing = () =>
      vi.fn().mockImplementation((uses: string) => {
        if (uses === 'ui.tapText') throw new Error('Text was not found.');
        return Promise.resolve({ summary: `Ran ${uses}.` });
      });
    const executedSteps = (execute: Mock) =>
      execute.mock.calls.map(([uses]) => uses as string);

    it('continues past a failed step and clears the run error', async () => {
      const { service, registryExecute, recordStepFailed } = createService({
        registryExecute: failing(),
        recordStepFailed: vi.fn().mockImplementation((run) => {
          run.error = 'Text was not found.';
          return Promise.resolve(true);
        }),
      });
      const run = { ...(createRun() as object), error: null } as never;
      const result = await service.executeSteps(
        [
          { id: 'tap', uses: 'ui.tapText', with: {}, onFailure: 'continue' },
          { id: 'after', uses: 'debug.log', with: {} },
        ],
        createState(),
        run,
        stepOptions,
      );
      expect(result).toEqual({ failed: false, stopped: false });
      expect(recordStepFailed).toHaveBeenCalledTimes(1);
      expect(executedSteps(registryExecute)).toEqual([
        'ui.tapText',
        'debug.log',
      ]);
      expect((run as { error: string | null }).error).toBeNull();
    });

    it('retries a step from its failure branch with a go-back step', async () => {
      const { service, registryExecute } = createService({
        registryExecute: failing(),
      });
      const result = await service.executeSteps(
        [
          {
            id: 'tap',
            uses: 'ui.tapText',
            with: {},
            onFailure: {
              steps: [{ id: 'retry', type: 'ref', target: 'tap', maxJumps: 2 }],
            },
          },
        ],
        createState(),
        { ...(createRun() as object), error: null } as never,
        stepOptions,
      );
      expect(result).toEqual({ failed: false, stopped: false });
      expect(executedSteps(registryExecute)).toEqual([
        'ui.tapText',
        'ui.tapText',
        'ui.tapText',
      ]);
    });

    it('stops the run successfully or fails it after a success', async () => {
      const stop = createService({
        registryExecute: vi.fn().mockResolvedValue({ summary: 'Logged.' }),
      });
      await expect(
        stop.service.executeSteps(
          [
            { id: 'log', uses: 'debug.log', with: {}, onSuccess: 'stop' },
            { id: 'after', uses: 'debug.log', with: {} },
          ],
          createState(),
          { ...(createRun() as object), error: null } as never,
          stepOptions,
        ),
      ).resolves.toEqual({ failed: false, stopped: true });
      expect(stop.registryExecute).toHaveBeenCalledTimes(1);

      const fail = createService({
        registryExecute: vi.fn().mockResolvedValue({ summary: 'Logged.' }),
      });
      const run = { ...(createRun() as object), error: null } as never;
      await expect(
        fail.service.executeSteps(
          [{ id: 'log', uses: 'debug.log', with: {}, onSuccess: 'fail' }],
          createState(),
          run,
          stepOptions,
        ),
      ).resolves.toEqual({ failed: true, stopped: false });
      expect((run as { error: string }).error).toContain('"log"');
    });

    it('ends a step at its timeout and follows the timeout outcome', async () => {
      const { service, registryExecute, recordStepFailed } = createService({
        registryExecute: vi
          .fn()
          .mockImplementation((uses: string) =>
            uses === 'flow.wait'
              ? new Promise(() => {})
              : Promise.resolve({ summary: 'Logged.' }),
          ),
      });
      const result = await service.executeSteps(
        [
          {
            id: 'wait',
            uses: 'flow.wait',
            with: {},
            timeoutMs: 100,
            onFailure: 'fail',
            onTimeout: {
              steps: [{ id: 'note', uses: 'debug.log', with: {} }],
            },
          },
        ],
        createState(),
        { ...(createRun() as object), error: null } as never,
        stepOptions,
      );
      expect(result).toEqual({ failed: false, stopped: false });
      expect(recordStepFailed.mock.calls[0][3]).toBe(
        'Step timed out after 100ms.',
      );
      expect(executedSteps(registryExecute)).toEqual([
        'flow.wait',
        'debug.log',
      ]);
    });
  });

  it('jumps back from a nested ref until its budget is spent, then continues', async () => {
    const { service, registryExecute, recordControlCompleted } = createService({
      registryExecute: vi.fn().mockResolvedValue({ summary: 'Logged.' }),
      evaluate: vi.fn().mockReturnValue(true),
    });
    const result = await service.executeSteps(
      [
        { id: 'open', uses: 'debug.log', with: {} },
        {
          id: 'check',
          type: 'condition',
          condition: { groups: [] },
          then: [{ id: 'retry', type: 'ref', target: 'open', maxJumps: 2 }],
        },
        { id: 'done', uses: 'debug.log', with: {} },
      ],
      createState(),
      createRun(),
      stepOptions,
    );

    expect(result).toEqual({ failed: false, stopped: false });
    // open runs once, then once per jump; done runs once after the budget is spent.
    expect(registryExecute).toHaveBeenCalledTimes(4);
    const refOutputs = recordControlCompleted.mock.calls
      .filter(([, , occurrence]) => occurrence.uses === 'flow.ref')
      .map(([, , , output]) => [output.jumped, output.jumps]);
    expect(refOutputs).toEqual([
      [true, 1],
      [true, 2],
      [false, 2],
    ]);
  });

  it.each([0, undefined])(
    'uses a resolved coordinate of %s or fails before dispatch when missing',
    async (x) => {
      const conditions = new AutomationConditionService();
      const { service, registryExecute, recordStepFailed } = createService({
        registryExecute: vi.fn().mockResolvedValue({ summary: 'Tapped.' }),
        resolveValueRef: vi.fn(conditions.resolveValueRef.bind(conditions)),
      });
      const state = createState();
      state.outputsByStepId.set('locate', { centerX: x });
      const result = await service.executeSteps(
        [
          {
            id: 'tap',
            uses: 'screen.tap',
            with: {
              x: {
                $ref: {
                  source: 'stepOutput',
                  stepId: 'locate',
                  outputKey: 'centerX',
                },
              },
              y: 0.5,
            },
          },
        ],
        state,
        createRun(),
        stepOptions,
      );
      expect(result.failed).toBe(x === undefined);
      if (x === undefined) {
        expect(registryExecute).not.toHaveBeenCalled();
        expect(recordStepFailed.mock.calls[0]?.[3]).toContain(
          'the step returned no value',
        );
      } else {
        expect(registryExecute).toHaveBeenCalledWith(
          'screen.tap',
          { x, y: 0.5 },
          expect.any(Object),
        );
      }
    },
  );

  it('marks commands the device agent runs as AI-driven and binds them to the run', async () => {
    const registryExecute = vi
      .fn()
      .mockImplementationOnce(
        async (_uses, _input, context: AutomationCommandContext) => {
          expect(context.aiDriven).toBeUndefined();
          return context.executeCommand!({
            uses: 'android.network.setEgressGateway',
            input: { gateway: 'Netherlands' },
          });
        },
      )
      .mockResolvedValueOnce({ summary: 'Routed.' });
    const { service } = createService({ registryExecute });

    await service.executeSteps(
      [{ id: 'agent', uses: 'ai.run', with: { capabilities: [] } }],
      createState(),
      createRun(),
      stepOptions,
    );

    expect(registryExecute).toHaveBeenLastCalledWith(
      'android.network.setEgressGateway',
      { gateway: 'Netherlands' },
      expect.objectContaining({ aiDriven: true, runId: 'run-1' }),
    );
  });

  it('stops before executing a step when the run is canceled', async () => {
    const { service, registryExecute } = createService();

    const result = await service.executeSteps(
      [{ id: 'tap', uses: 'android.tap', with: { x: 1, y: 2 } }],
      createState(),
      createRun(),
      {
        ...stepOptions,
        abortSignal: AbortSignal.abort(),
      },
    );

    expect(result).toEqual({ failed: false, stopped: true });
    expect(registryExecute).not.toHaveBeenCalled();
  });

  it('does not dispatch a command if cancellation arrives while recording its start', async () => {
    const cancellation = new AbortController();
    const { service, registryExecute, recordStepFailed } = createService({
      recordActionStarted: vi.fn(async () => cancellation.abort()),
    });
    await expect(
      service.executeSteps(
        [{ id: 'tap', uses: 'android.tap', with: { x: 1, y: 2 } }],
        createState(),
        createRun(),
        {
          ...stepOptions,
          abortSignal: cancellation.signal,
        },
      ),
    ).resolves.toEqual({ failed: false, stopped: true });
    expect(registryExecute).not.toHaveBeenCalled();
    expect(recordStepFailed).not.toHaveBeenCalled();
  });

  it('does not enter a repeat when the run stopped before recording it', async () => {
    const { service, registryExecute } = createService({
      recordControlStarted: vi.fn().mockResolvedValue(false),
    });
    await expect(
      service.executeSteps(
        [
          {
            id: 'repeat',
            type: 'repeat',
            count: 1,
            maxIterations: 1,
            steps: [{ id: 'wait', uses: 'flow.wait', with: { durationMs: 1 } }],
          },
        ],
        createState(),
        createRun(),
        stepOptions,
      ),
    ).resolves.toEqual({ failed: false, stopped: true });
    expect(registryExecute).not.toHaveBeenCalled();
  });

  it.each(['success', 'failure', 'revoked'])(
    'keeps secrets out of recorded %s results',
    async (outcome) => {
      const value = 'private test marker';
      const registryExecute = vi.fn().mockImplementation(() => {
        if (outcome === 'failure') throw new Error(value);
        return { summary: value, data: { observed: value } };
      });
      const assertSecretAccess = vi.fn(async () => {
        if (outcome === 'revoked') throw new Error('revoked');
      });
      const { service, recordActionCompleted, recordStepFailed } =
        createService({ registryExecute });
      const state = {
        ...createState(),
        secretInputs: new Set(['marker']),
        inputs: { marker: value },
        assertSecretAccess,
      };
      const run = createRun();
      const result = await service.executeSteps(
        [
          {
            id: 'compare',
            uses: 'android.assertTextExists',
            with: { text: { $input: 'marker' } },
          },
        ],
        state,
        run,
        stepOptions,
      );
      expect(assertSecretAccess).toHaveBeenCalledTimes(1);
      expect(result.failed).toBe(outcome !== 'success');
      expect(registryExecute).toHaveBeenCalledTimes(
        outcome === 'revoked' ? 0 : 1,
      );
      if (outcome === 'success')
        expect(recordActionCompleted).toHaveBeenCalledWith(
          run,
          state,
          expect.any(Object),
          { summary: privateStepTexts.succeeded },
        );
      else
        expect(recordStepFailed).toHaveBeenCalledWith(
          run,
          state,
          expect.any(Object),
          privateStepTexts.failed,
          undefined,
        );
    },
  );

  describe('on an external device', () => {
    const phone = {
      id: 'phone',
      kind: 'external' as const,
      ownerUserId: 'user-1',
      attachmentId: 'attachment-1',
    };

    it('authorizes each command that touches the device right before it runs', async () => {
      const calls: string[] = [];
      const { service } = createService({
        registryExecute: vi.fn((uses: string) => {
          calls.push(`run ${uses}`);
          return Promise.resolve({ summary: 'Done.' });
        }),
      });
      const target = androidWorkflowTarget(
        {
          automationAdapters: vi.fn(),
          connectedDeviceAdapters: () => ({ adb: {}, display: {} }) as never,
          withAutomationTarget: (app, _signal, operation) => {
            calls.push('check device');
            return operation(app);
          },
        },
        {
          target: phone,
          canUseInternet: false,
          authorizeTarget: (_signal, command) => {
            calls.push(`authorize ${command}`);
            return Promise.resolve({ canUseInternet: false });
          },
        },
      );

      await service.executeSteps(
        [
          { id: 'log', uses: 'debug.log', with: { message: 'Hi' } },
          { id: 'wait', uses: 'flow.wait', with: { durationMs: 1 } },
          { id: 'tap', uses: 'android.tap', with: { x: 1, y: 2 } },
        ],
        { ...createState(), target },
        createRun(),
        stepOptions,
      );

      expect(calls).toEqual([
        'run debug.log',
        'run flow.wait',
        'authorize android.tap',
        'check device',
        'run android.tap',
      ]);
    });

    it('refuses a command that only managed devices support', async () => {
      const { service, registryExecute, recordStepFailed } = createService();
      const target = androidWorkflowTarget(
        {
          automationAdapters: vi.fn(),
          connectedDeviceAdapters: () => ({ adb: {}, display: {} }) as never,
          withAutomationTarget: vi.fn(),
        },
        {
          target: phone,
          canUseInternet: false,
          authorizeTarget: async () => ({ canUseInternet: false }),
        },
      );

      await service.executeSteps(
        [{ id: 'rotate', uses: 'android.rotateDisplay', with: {} }],
        { ...createState(), target },
        createRun(),
        stepOptions,
      );

      expect(registryExecute).not.toHaveBeenCalled();
      expect(recordStepFailed).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        expect.objectContaining({ stepId: 'rotate' }),
        'Command "android.rotateDisplay" is not available on this machine.',
        undefined,
      );
    });
  });

  it('executes action steps and records successful output', async () => {
    const registryExecute = vi.fn().mockResolvedValue({
      summary: 'Tapped.',
      data: { touched: true },
    });
    const { service, recordActionStarted, recordActionCompleted } =
      createService({ registryExecute });
    const state = createState();
    const run = createRun();

    const result = await service.executeSteps(
      [{ id: 'tap', uses: 'android.tap', with: { x: 1, y: 2 } }],
      state,
      run,
      stepOptions,
    );

    expect(result).toEqual({ failed: false, stopped: false });
    expect(registryExecute).toHaveBeenCalledWith(
      'android.tap',
      { x: 1, y: 2 },
      expect.objectContaining({
        android: expect.any(Object),
        pointer: expect.any(Object),
        runId: state.runId,
        ownerUserId: 'user-1',
        stepId: 'tap',
        path: 'steps[0]',
      }),
    );
    const occurrence = expect.objectContaining({
      stepId: 'tap',
      uses: 'android.tap',
      path: 'steps[0]',
      startedAt: expect.any(String),
    });
    expect(recordActionStarted).toHaveBeenCalledWith(run, occurrence);
    expect(recordActionCompleted).toHaveBeenCalledWith(run, state, occurrence, {
      summary: 'Tapped.',
      data: { touched: true },
    });
  });

  it('dispatches fresh AI defaults and preserves explicit capability lists', async () => {
    const registryExecute = vi.fn().mockResolvedValue({ summary: 'Done.' });
    const { service } = createService({ registryExecute });
    const state = { ...createState(), defaultAiCapabilities: ['flow.wait'] };
    const prompt = 'Wait for the device';
    await expect(
      service.executeSteps(
        [
          { id: 'default-ai', uses: 'ai.run', with: { prompt } },
          {
            id: 'explicit-ai',
            uses: 'ai.run',
            with: { prompt, capabilities: [] },
          },
        ],
        state,
        createRun(),
        stepOptions,
      ),
    ).resolves.toEqual({ failed: false, stopped: false });
    expect(registryExecute).toHaveBeenNthCalledWith(
      1,
      'ai.run',
      { prompt, capabilities: ['flow.wait'] },
      expect.any(Object),
    );
    expect(registryExecute).toHaveBeenNthCalledWith(
      2,
      'ai.run',
      { prompt, capabilities: [] },
      expect.any(Object),
    );
  });

  it('fails closed when an omitted capability list has no grant', async () => {
    const { service, registryExecute } = createService();
    const step = { id: 'default-ai', uses: 'ai.run', with: { prompt: 'Wait' } };
    await expect(
      service.executeSteps([step], createState(), createRun(), stepOptions),
    ).resolves.toEqual({ failed: true, stopped: false });
    expect(registryExecute).not.toHaveBeenCalled();
  });

  it('dispatches a grounded AI command with workflow OCR tracing and cancellation', async () => {
    const visionSnapshot = {
      snapshotId: 'screen-1',
    } as AutomationScreenObservation;
    const recordOcrExchange = vi.fn();
    const ocrExchangeRecorder = vi
      .fn()
      .mockReturnValue({ record: recordOcrExchange });
    const { signal } = new AbortController();
    const request = {
      uses: 'vision.locate',
      input: { query: 'Żappka' },
      signal,
      visionSnapshot,
    };
    const cancellation = new AbortController();
    const registryExecute = vi
      .fn()
      .mockImplementationOnce(
        async (_uses, _input, context: AutomationCommandContext) => {
          const { executeCommand } = context;
          if (!executeCommand) throw new Error('Command dispatch is missing.');
          const result = await executeCommand(request);
          cancellation.abort();
          await expect(executeCommand(request)).rejects.toThrow(
            'Automation run was canceled.',
          );
          return result;
        },
      )
      .mockResolvedValueOnce({ summary: 'Located Żappka.' });
    const { service } = createService({ registryExecute, ocrExchangeRecorder });
    const state = createState();

    await expect(
      service.executeSteps(
        [
          {
            id: 'agent',
            uses: 'ai.run',
            with: { prompt: 'Find Żappka', capabilities: ['vision.locate'] },
          },
        ],
        state,
        createRun('workflow-1'),
        { ...stepOptions, abortSignal: cancellation.signal },
      ),
    ).resolves.toEqual({ failed: false, stopped: true });
    expect(registryExecute).toHaveBeenCalledTimes(2);
    expect(registryExecute).toHaveBeenNthCalledWith(
      2,
      'vision.locate',
      request.input,
      expect.objectContaining({
        screen: expect.any(Object),
        abortSignal: signal,
        visionSnapshot,
        recordOcrExchange,
        withTarget: expect.any(Function),
      }),
    );
  });

  it.each(['vision.observe', 'vision.locate'])(
    'releases Android target admission while workflow %s awaits OCR',
    async (uses) => {
      const recognitionStarted = deferred();
      const finishRecognition = deferred();
      const ocr = {
        recognize: vi.fn(async () => {
          recognitionStarted.resolve();
          await finishRecognition.promise;
          return { result: { status: 'available', detections: [] } };
        }),
      };
      const vision = new AutomationVisionService(
        new AutomationVisionCaptureService(ocr as never),
        new AutomationVisionFusionService(),
        {} as never,
      );
      const command = new VisionAutomationCommandsService({} as never, vision)
        .list()
        .find((command) => command.uses === uses)!;
      const tap = vi.fn();
      const registryExecute = vi.fn(
        (
          name: string,
          input: unknown,
          context: AutomationCommandContext & TargetAdapters,
        ) => (name === uses ? command.execute(input, context) : tap()),
      );
      const adb = {
        screenshot: vi.fn().mockResolvedValue({
          dataUrl: '',
          mimeType: 'image/png',
          capturedAt: 'now',
        }),
        dumpUi: vi.fn().mockResolvedValue({ status: 'failed' }),
      };
      let admitted = 0;
      let replaced = false;
      const withAutomationTarget: AndroidAppsAutomationPort['withAutomationTarget'] =
        async (target, _signal, operation) => {
          if (replaced) throw new Error('Target runtime changed.');
          admitted++;
          try {
            return await operation(target);
          } finally {
            admitted--;
          }
        };
      const { service, recordStepFailed } = createService({ registryExecute });
      const execution = service.executeSteps(
        [
          {
            id: 'vision',
            uses,
            with: uses === 'vision.locate' ? { query: 'Settings' } : {},
          },
          { id: 'tap', uses: 'android.tap', with: { x: 0.5, y: 0.5 } },
        ],
        createState({ withAutomationTarget, adb }),
        createRun(),
        stepOptions,
      );
      await recognitionStarted.promise;
      try {
        expect(adb.dumpUi).toHaveBeenCalledTimes(1);
        expect(admitted).toBe(0);
        replaced = true;
      } finally {
        finishRecognition.resolve();
        await execution;
      }
      await expect(execution).resolves.toEqual({
        failed: true,
        stopped: false,
      });
      expect(recordStepFailed).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        expect.objectContaining({ stepId: 'tap' }),
        'Target runtime changed.',
        undefined,
      );
      expect(tap).not.toHaveBeenCalled();
    },
  );
});
