import { describe, it, expect, vi, type Mock } from 'vitest';
import { z } from 'zod';
import { AutomationAiActionExecutor } from './automation-ai-action-executor.service';
import type { AutomationAiHarnessContext } from './automation-ai.types';
import type { AutomationAiRunInput } from './automation-ai.types';
import { DeviceAgentRunState } from './automation-device-agent-run-state';
import { createTargetSession } from './automation-device-target-session';
import type { DeviceAgentDecision } from './core/device-decision';
import type { AutomationObservedScreen } from '../vision/automation-vision.types';

type ActDecision = Extract<DeviceAgentDecision, { kind: 'act' }>;
type EmittedEvent = {
  type: string;
  message: string;
  data: Record<string, unknown>;
};

const screenOf = (run: string) => ({ identity: () => run });

const screen = (
  snapshotId: string,
  image = snapshotId,
): AutomationObservedScreen =>
  ({
    plannerText: `snapshotId=${snapshotId}`,
    observation: {
      snapshotId,
      aiImage: { dataUrl: `data:image/jpeg;base64,${image}` },
      detections: [],
      candidates: [
        {
          id: 'candidate-1',
          label: 'Settings',
          source: 'ocr',
          confidence: 0.9,
          bounds: { left: 0.1, top: 0.2, width: 0.2, height: 0.1 },
        },
      ],
      markedScreenshotId: `som-${snapshotId}`,
    },
  }) as never;

const runInput = (
  overrides: Partial<AutomationAiRunInput> = {},
): AutomationAiRunInput => ({
  prompt: 'Open settings',
  maxActions: 5,
  timeoutMs: 60_000,
  ...overrides,
});

const actDecision = (
  action: ActDecision['action'],
  snapshotId = 'screen-1',
): ActDecision => ({
  kind: 'act',
  snapshotId,
  intent: 'do it',
  expectedOutcome: 'it is done',
  action,
});

const setup = ({
  executeCommand = vi.fn().mockResolvedValue({ summary: 'ok' }),
  observe = vi.fn().mockResolvedValue(screen('screen-2')),
  shownRun = 'run-1',
}: {
  executeCommand?: Mock;
  observe?: Mock;
  shownRun?: string;
} = {}) => {
  const emitted: EmittedEvent[] = [];
  const events = {
    emitWhileRunning: vi.fn(async (event: EmittedEvent) => {
      emitted.push(event);
    }),
  };
  const perception = { observe };
  const executor = new AutomationAiActionExecutor(
    events as never,
    perception as never,
  );
  const context = {
    runId: 'run-1',
    ownerUserId: 'user-1',
    stepId: 'step-1',
    screen: screenOf(shownRun),
    executeCommand,
    withTarget: vi.fn(),
  } as unknown as AutomationAiHarnessContext;
  const state = new DeviceAgentRunState(
    createTargetSession(screenOf('run-1')),
    screen('screen-1'),
  );
  return { executor, context, state, emitted, executeCommand, observe };
};

const types = (emitted: EmittedEvent[]) => emitted.map(({ type }) => type);

describe('AutomationAiActionExecutor', () => {
  describe('executeAction', () => {
    it('rejects decisions made on a stale snapshot without dispatching', async () => {
      const { executor, context, state, emitted, executeCommand } = setup();

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'key', key: 'BACK' }, 'screen-0'),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(executeCommand).not.toHaveBeenCalled();
      expect(state.actions).toBe(1);
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'ai.guardrail.triggered',
          message: 'Stale snapshot screen-0; latest is screen-1.',
          data: expect.objectContaining({ latestSnapshotId: 'screen-1' }),
        }),
      ]);
      expect(state.trajectory.at(-1)).toMatchObject({
        action: 'key',
        failed: true,
      });
    });

    it('rejects taps whose candidate is not on the current screen', async () => {
      const { executor, context, state, emitted, executeCommand } = setup();

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'tap', candidateId: 'missing' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(executeCommand).not.toHaveBeenCalled();
      expect(emitted.map(({ message }) => message)).toEqual([
        'Tap target is missing or stale.',
      ]);
    });

    it('rejects capabilities outside the run policy and unrouted capabilities', async () => {
      const { executor, context, state, emitted, executeCommand } = setup();

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({
          type: 'invoke_capability',
          uses: 'android.pushFile',
          input: {},
        }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });
      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({
          type: 'invoke_capability',
          uses: 'android.listPackages',
          input: {},
        }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(executeCommand).not.toHaveBeenCalled();
      expect(emitted.map(({ message }) => message)).toEqual([
        "Tool android.pushFile is outside this run's capability policy.",
        'Tool android.listPackages is not offered in this run because the goal does not clearly ask for it.',
      ]);
      expect(state.consecutiveFailures).toBe(2);
    });

    it.each([
      [true, { textLength: 7 }, 'Type [7 characters]'],
      [false, { text: 'hunter2' }, 'Type hunter2'],
    ])(
      'records what it typed in a run with a secret (%s) as %j',
      async (hasSecretInput, input, intent) => {
        const { executor, context, state, emitted, executeCommand } = setup();
        await executor.executeAction({
          input: runInput(),
          context: { ...context, hasSecretInput },
          state,
          decision: {
            ...actDecision({ type: 'input_text', text: 'hunter2' }),
            intent: 'Type hunter2',
          },
          deadline: Date.now() + 10_000,
          capabilities: [],
        });

        expect(executeCommand).toHaveBeenCalledWith(
          expect.objectContaining({ input: { text: 'hunter2' } }),
        );
        expect(emitted[0]).toMatchObject({
          type: 'ai.tool.started',
          message: intent,
        });
        expect(emitted[1]).toMatchObject({
          type: 'ai.tool.arguments',
          data: { uses: 'screen.typeText', input },
        });
        expect(JSON.stringify(emitted).includes('hunter2')).toBe(
          !hasSecretInput,
        );
      },
    );

    it('throws when the target application changed since the run started', async () => {
      const { executor, context, state, executeCommand } = setup({
        shownRun: 'run-2',
      });

      await expect(
        executor.executeAction({
          input: runInput(),
          context,
          state,
          decision: actDecision({ type: 'key', key: 'BACK' }),
          deadline: Date.now() + 10_000,
          capabilities: [],
        }),
      ).rejects.toThrow(/Automation target changed/);
      expect(executeCommand).not.toHaveBeenCalled();
    });

    it('dispatches a candidate tap, observes the new screen and records completion', async () => {
      const { executor, context, state, emitted, executeCommand, observe } =
        setup();
      const deadline = Date.now() + 10_000;
      const before = state.observation;

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'tap', candidateId: 'candidate-1' }),
        deadline,
        capabilities: [],
      });

      expect(executeCommand).toHaveBeenCalledWith({
        uses: 'screen.tap',
        input: { x: expect.closeTo(0.2), y: expect.closeTo(0.25) },
        signal: undefined,
        deadline,
        visionSnapshot: before,
      });
      expect(observe).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: 'after:screen.tap',
          uses: 'screen.tap',
          deadline,
        }),
      );
      expect(types(emitted)).toEqual([
        'ai.tool.started',
        'ai.tool.arguments',
        'ai.tool.completed',
      ]);
      expect(emitted[2].data).toMatchObject({
        uses: 'screen.tap',
        failed: false,
        commandOutcome: 'succeeded',
        evidenceOutcome: 'succeeded',
        unchanged: false,
        snapshotId: 'screen-2',
      });
      expect(state.observation.snapshotId).toBe('screen-2');
      expect(state.consecutiveFailures).toBe(0);
    });

    it('downgrades an unchanged screen to uncertain and blocks the identical retry', async () => {
      const { executor, context, state, emitted, executeCommand } = setup({
        observe: vi
          .fn()
          .mockResolvedValueOnce(screen('screen-2', 'screen-1'))
          .mockResolvedValue(screen('screen-3', 'screen-1')),
      });
      const decision = actDecision({ type: 'key', key: 'BACK' });

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision,
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      const failed = emitted.at(-1);
      expect(failed?.type).toBe('ai.tool.failed');
      expect(failed?.message).toContain('Screen did not change.');
      expect(failed?.data).toMatchObject({
        commandOutcome: 'succeeded',
        evidenceOutcome: 'uncertain',
        unchanged: true,
      });

      // The failed command is remembered against the latest snapshot.
      emitted.length = 0;
      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'key', key: 'BACK' }, 'screen-2'),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(executeCommand).toHaveBeenCalledTimes(1);
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'ai.guardrail.triggered',
          message: expect.stringContaining(
            'android.key already failed with these inputs',
          ),
        }),
      ]);
    });

    it('records invalid command input from a dispatch failure after observing the screen', async () => {
      const zodError = z
        .object({ packageName: z.string() })
        .safeParse({}).error;
      const { executor, context, state, emitted } = setup({
        executeCommand: vi.fn().mockRejectedValue(zodError),
      });

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'launch_app', packageName: '' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      const failed = emitted.at(-1);
      expect(failed?.type).toBe('ai.tool.failed');
      expect(failed?.message).toMatch(/^Invalid command input\. packageName: /);
      expect(failed?.data).toMatchObject({ uses: 'android.launchPackage' });
      // The screen changed, so the same input is not blocked as a repeat.
      expect(state.observation.snapshotId).toBe('screen-2');
      expect(
        state.repeatsFailedCommand('android.launchPackage', {
          packageName: '',
        }),
      ).toBe(false);
    });

    it('redacts secrets from dispatch errors and blocks the repeat when the screen did not change', async () => {
      const { executor, context, state, emitted } = setup({
        executeCommand: vi
          .fn()
          .mockRejectedValue(new Error('denied: Bearer abc.def-123')),
        observe: vi.fn().mockResolvedValue(screen('screen-2', 'screen-1')),
      });

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'input_text', text: 'hello' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(emitted.at(-1)).toMatchObject({
        type: 'ai.tool.failed',
        message: 'denied: Bearer [redacted]',
      });
      expect(
        state.repeatsFailedCommand('screen.typeText', { text: 'hello' }),
      ).toBe(true);
    });

    it('reports observation-unavailable when the post-action observation fails', async () => {
      const { executor, context, state, emitted, executeCommand } = setup({
        observe: vi.fn().mockRejectedValue(new Error('vision offline')),
      });

      const result = await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'key', key: 'HOME' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(result).toBe('observation-unavailable');
      expect(executeCommand).toHaveBeenCalledTimes(1);
      expect(emitted.at(-1)).toMatchObject({
        type: 'ai.tool.failed',
        message: 'vision offline',
        data: { uses: 'android.key' },
      });
      expect(state.observation.snapshotId).toBe('screen-1');
    });

    it('runs typed capabilities without observing and strips pulled file contents', async () => {
      const { executor, context, state, emitted, executeCommand, observe } =
        setup({
          executeCommand: vi.fn().mockResolvedValue({
            summary: 'Pulled file with key sk-abcdefghijklmnop',
            data: { contentBase64: 'AAAA', sizeBytes: 3 },
          }),
        });
      const capability = { uses: 'android.pullFile' };

      await executor.executeAction({
        input: runInput({ capabilities: ['android.pullFile'] }),
        context,
        state,
        decision: actDecision({
          type: 'invoke_capability',
          uses: 'android.pullFile',
          input: { path: '/sdcard/a.txt' },
        }),
        deadline: Date.now() + 10_000,
        capabilities: [capability] as never,
      });

      expect(observe).not.toHaveBeenCalled();
      expect(executeCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          uses: 'android.pullFile',
          visionSnapshot: undefined,
        }),
      );
      const completed = emitted.at(-1);
      expect(completed?.type).toBe('ai.tool.completed');
      expect(completed?.message).toBe('Pulled file with key sk-[redacted]');
      expect(completed?.data.data).toEqual({ sizeBytes: 3 });
      expect(state.evidence.at(-1)).toMatchObject({
        kind: 'typed-result',
        command: 'android.pullFile',
        eligibleForCompletion: true,
      });
    });

    it('adds a recovery hint when a package launch reports it is not installed', async () => {
      const { executor, context, state, emitted } = setup({
        executeCommand: vi.fn().mockResolvedValue({
          summary: 'Package missing.',
          outcome: 'failed',
          data: { installed: false },
        }),
      });

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'launch_app', packageName: 'com.x' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(emitted.at(-1)).toMatchObject({
        type: 'ai.tool.failed',
        message:
          'Package missing. Find an installed package using a routed discovery capability or the visible launcher.',
        data: expect.objectContaining({
          commandOutcome: 'failed',
          evidenceOutcome: 'failed',
          failed: true,
        }),
      });
    });

    it('admits vision.locate matches as tappable lookup candidates', async () => {
      const executeCommand = vi.fn().mockResolvedValue({
        summary: 'Found Wi-Fi.',
        snapshotMatches: {
          snapshotId: 'screen-1',
          matches: [
            {
              label: 'Wi-Fi',
              source: 'ocr',
              confidence: 0.8,
              bounds: { left: 0.5, top: 0.5, width: 0.2, height: 0.2 },
            },
          ],
        },
      });
      const { executor, context, state, emitted } = setup({ executeCommand });
      const capability = { uses: 'vision.locate' };

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({
          type: 'invoke_capability',
          uses: 'vision.locate',
          input: { query: 'Wi-Fi' },
        }),
        deadline: Date.now() + 10_000,
        capabilities: [capability] as never,
      });

      expect(executeCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({ visionSnapshot: state.observation }),
      );
      const completed = emitted.at(-1);
      expect(completed?.data).toMatchObject({
        snapshotId: 'screen-1',
        data: {
          lookupMatches: [expect.objectContaining({ id: 'lookup-1-1' })],
        },
      });

      await executor.executeAction({
        input: runInput(),
        context,
        state,
        decision: actDecision({ type: 'tap', candidateId: 'lookup-1-1' }),
        deadline: Date.now() + 10_000,
        capabilities: [],
      });

      expect(executeCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({
          uses: 'screen.tap',
          input: { x: expect.closeTo(0.6), y: expect.closeTo(0.6) },
        }),
      );
    });
  });

  describe('executeEscalation', () => {
    const escalation = (program: string, args: string[]) => ({
      kind: 'request_escalation' as const,
      reason: 'diagnose',
      program,
      args,
    });

    it('refuses raw shell when the run does not allow it', async () => {
      const { executor, context, state, emitted, executeCommand } = setup();

      await executor.executeEscalation({
        input: runInput(),
        context,
        state,
        deadline: Date.now() + 10_000,
        decision: escalation('getprop', []),
      });

      expect(executeCommand).not.toHaveBeenCalled();
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'ai.guardrail.triggered',
          message: 'Raw ADB shell is disabled for this run.',
          data: expect.objectContaining({ program: 'getprop' }),
        }),
      ]);
      expect(state.actions).toBe(0);
      expect(state.trajectory.at(-1)).toMatchObject({
        action: 'request_escalation',
        failed: true,
      });
    });

    it('refuses commands outside the read-only allowlist', async () => {
      const { executor, context, state, emitted, executeCommand } = setup();

      await executor.executeEscalation({
        input: runInput({ rawShellPolicy: 'allowlisted' }),
        context,
        state,
        deadline: Date.now() + 10_000,
        decision: escalation('rm', ['-rf', '/sdcard']),
      });

      expect(executeCommand).not.toHaveBeenCalled();
      expect(emitted.map(({ message }) => message)).toEqual([
        'Requested ADB command is outside the read-only escalation allowlist.',
      ]);
    });

    it('runs an allowlisted diagnostic and records its exit code', async () => {
      const executeCommand = vi.fn().mockResolvedValue({
        summary: 'raw output',
        data: { exitCode: 0, stdout: '14' },
      });
      const { executor, context, state, emitted } = setup({ executeCommand });
      const deadline = Date.now() + 10_000;

      await executor.executeEscalation({
        input: runInput({ rawShellPolicy: 'allowlisted' }),
        context,
        state,
        deadline,
        decision: escalation('getprop', ['ro.build.version.release']),
      });

      expect(executeCommand).toHaveBeenCalledWith({
        uses: 'android.adbShell',
        input: {
          command: 'getprop ro.build.version.release',
          timeoutMs: 10_000,
        },
        signal: undefined,
        deadline,
      });
      expect(emitted).toEqual([
        expect.objectContaining({
          type: 'ai.tool.completed',
          message: 'Read-only diagnostic completed (exit code 0).',
          data: expect.objectContaining({
            uses: 'android.adbShell',
            failed: false,
            commandOutcome: 'succeeded',
          }),
        }),
      ]);
      expect(state.evidence.at(-1)).toMatchObject({
        data: { exitCode: 0, stdout: '14' },
      });
      expect(state.actions).toBe(1);
    });

    it('records a failed diagnostic and rejects the identical retry', async () => {
      const executeCommand = vi
        .fn()
        .mockRejectedValue(new Error('adb unreachable'));
      const { executor, context, state, emitted } = setup({ executeCommand });
      const args = {
        input: runInput({ rawShellPolicy: 'allowlisted' as const }),
        context,
        state,
        deadline: Date.now() + 10_000,
        decision: escalation('dumpsys', ['window']),
      };

      await executor.executeEscalation(args);
      await executor.executeEscalation(args);

      expect(executeCommand).toHaveBeenCalledTimes(1);
      expect(types(emitted)).toEqual([
        'ai.tool.failed',
        'ai.guardrail.triggered',
      ]);
      expect(emitted[0].message).toBe('adb unreachable');
      expect(emitted[1].message).toBe(
        'This read-only diagnostic already failed in the current screen state. Choose a different action.',
      );
    });

    it('reports a non-success outcome as a failed diagnostic', async () => {
      const { executor, context, state, emitted } = setup({
        executeCommand: vi.fn().mockResolvedValue({
          summary: 'error',
          outcome: 'failed',
          data: { exitCode: 2 },
        }),
      });

      await executor.executeEscalation({
        input: runInput({ rawShellPolicy: 'allowlisted' }),
        context,
        state,
        deadline: Date.now() + 10_000,
        decision: escalation('settings', ['get', 'global', 'airplane_mode_on']),
      });

      expect(emitted.at(-1)).toMatchObject({
        type: 'ai.tool.failed',
        message:
          'Read-only diagnostic failed (exit code 2). Review the arguments or choose another route.',
      });
      expect(
        state.repeatsFailedCommand('android.adbShell', {
          command: 'settings get global airplane_mode_on',
          timeoutMs: 10_000,
        }),
      ).toBe(true);
    });
  });
});
