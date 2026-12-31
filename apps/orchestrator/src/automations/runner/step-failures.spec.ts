import { describe, it, expect } from 'vitest';
import { ConflictException } from '@nestjs/common';
import type { AndroidAppsAutomationPort } from '../../android-apps/contracts/android-apps-automation.port';
import { androidWorkflowTarget } from '../../android-apps/workflows/android-workflow-target';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { commandRegistry } from '../testing/command-registry';
import type { AutomationExecutionState } from './automation-runner-execution.types';
import { AutomationRunnerRecorderService } from './automation-runner-recorder.service';
import type { AutomationStepResult } from './automation-runner.types';
import { AutomationStepExecutorService } from './automation-step-executor.service';
import { maxStoredTextLength } from './stored-step-output';

const device = {
  id: 'app-1',
  name: 'Demo',
  containerStartedAt: '2026-11-12T10:00:00Z',
};

/** Real commands, executor and recorder on a device whose ADB answers as given. */
const runOn = async (
  adb: Record<string, unknown>,
  steps: Parameters<AutomationStepExecutorService['executeSteps']>[0],
) => {
  const results: AutomationStepResult[] = [];
  const events: { data: unknown }[] = [];
  const conditions = new AutomationConditionService();
  const executor = new AutomationStepExecutorService(
    commandRegistry(),
    {} as never,
    new AutomationRunnerRecorderService({
      emitWhileRunning: () => Promise.resolve(true),
      recordStepOutcome: (
        event: { data: unknown },
        result: AutomationStepResult,
      ) => {
        events.push(event);
        results.push(result);
        return Promise.resolve(true);
      },
    } as never),
    conditions,
  );
  const withAutomationTarget: AndroidAppsAutomationPort['withAutomationTarget'] =
    (app, _signal, operation) => operation(app);
  const state: AutomationExecutionState = {
    target: androidWorkflowTarget(
      {
        withAutomationTarget,
        automationAdapters: () =>
          ({ adb, display: {}, networkPolicy: {} }) as never,
        connectedDeviceAdapters: () => ({}) as never,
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
    outputsByStepId: new Map(),
  };
  const run = { id: 'run-1', ownerUserId: 'user-1', error: null };
  const ending = await executor.executeSteps(steps, state, run as never, {
    abortSignal: new AbortController().signal,
    path: 'steps',
    admitTargetWork: (operation) => operation(),
  });
  return { ending, results, events, state, conditions, run };
};

const failed = { failed: true, stopped: false };
const stopped = { failed: false, stopped: true };
const shell = (exitCode: number, stderr = '') => ({
  shell: () => Promise.resolve({ exitCode, stdout: '', stderr }),
});

describe('how a step that did not work ends', () => {
  it.each([
    ['android.adbShell', { command: 'false' }],
    ['android.launchPackage', { packageName: 'com.example.app' }],
    [
      'android.launchPackage',
      { packageName: 'com.example.app', requireSuccess: false },
    ],
    ['android.listPackages', {}],
    ['android.openSystemSettings', {}],
  ])('fails %s when its command failed', async (uses, input) => {
    const { ending, results, run } = await runOn(shell(1, 'boom'), [
      { id: 'step', uses, with: input },
    ]);
    expect(ending).toEqual(failed);
    expect(results[0]).toMatchObject({
      status: 'failed',
      output: { commandOutcome: 'failed' },
    });
    expect(results[0].error).toBeTruthy();
    expect(run.error).toBe(results[0].error);
  });

  it('keeps what a failed command found out, for its failure branch', async () => {
    const { ending, results } = await runOn(shell(3, 'boom'), [
      {
        id: 'step',
        uses: 'android.adbShell',
        with: { command: 'exit 3' },
        onFailure: 'continue',
      },
    ]);
    expect(ending).toEqual({ failed: false, stopped: false });
    expect(results[0].output).toMatchObject({ exitCode: 3, stderr: 'boom' });
    expect(results[0].error).toBe(
      'Shell command failed with exit code 3. stderr: boom',
    );
  });

  it('fails a clipboard read that the device does not support', async () => {
    const { ending } = await runOn(
      { getClipboard: () => Promise.resolve({ text: '', supported: false }) },
      [{ id: 'step', uses: 'clipboard.read', with: {} }],
    );
    expect(ending).toEqual(failed);
  });

  it('keeps an answer of "not found" a success', async () => {
    const { ending, results } = await runOn(
      { fileExists: () => Promise.resolve(false) },
      [
        {
          id: 'step',
          uses: 'android.fileExists',
          with: { path: '/sdcard/a.txt' },
        },
      ],
    );
    expect(ending).toEqual({ failed: false, stopped: false });
    expect(results[0].output).toMatchObject({ commandOutcome: 'not_found' });
  });

  it('always tells later steps how the command ended', async () => {
    const lost = 'Display sidecar ADB API is not reachable: fetch failed';
    for (const [error, outcome] of [
      [new Error('Broken.'), 'failed'],
      [
        new ConflictException(lost, {
          cause: new TargetOperationError(lost, 'uncertain'),
        }),
        'uncertain',
      ],
    ] as const) {
      const { state, conditions } = await runOn(
        { tap: () => Promise.reject(error) },
        [
          {
            id: 'step',
            uses: 'android.tap',
            with: { x: 1, y: 1 },
            onFailure: 'continue',
          },
        ],
      );
      expect(
        conditions.resolveValueRef(
          { source: 'stepOutput', stepId: 'step', outputKey: 'commandOutcome' },
          state,
        ),
      ).toBe(outcome);
    }
  });
});

describe('which failures are timeouts', () => {
  const outcomes = { onTimeout: 'stop', onFailure: 'fail' } as const;

  it('does not read a timeout into the text of the workflow', async () => {
    const { ending } = await runOn({}, [
      {
        id: 'step',
        uses: 'flow.fail',
        with: { reason: 'Login timed out' },
        ...outcomes,
      },
    ]);
    expect(ending).toEqual(failed);
  });

  it.each(['android.waitForText', 'android.tapText'])(
    'ends %s as a timeout when the text never appears',
    async (uses) => {
      const { ending } = await runOn(
        { uiText: () => Promise.resolve({ status: 'not_found' }) },
        [{ id: 'step', uses, with: { text: 'OK' }, ...outcomes }],
      );
      expect(ending).toEqual(stopped);
    },
  );
});

it('keeps large outputs for the run, but not in its history', async () => {
  const contentBase64 = 'A'.repeat(maxStoredTextLength + 4);
  const stdout = 'x y '.repeat(maxStoredTextLength);
  const { state, results, events } = await runOn(
    {
      pullFile: () =>
        Promise.resolve({ path: '/sdcard/a', contentBase64, sizeBytes: 1 }),
      shell: () => Promise.resolve({ exitCode: 0, stdout, stderr: '' }),
    },
    [
      { id: 'pull', uses: 'android.pullFile', with: { path: '/sdcard/a' } },
      { id: 'shell', uses: 'android.adbShell', with: { command: 'dump' } },
    ],
  );
  expect(state.outputsByStepId.get('pull')?.contentBase64).toBe(contentBase64);
  expect(results[0].output?.contentBase64).toMatch(/encoded data omitted/);
  expect(results[1].output?.stdout).toMatch(/^x y [\s\S]* not saved\]$/);
  expect(JSON.stringify(results).length).toBeLessThan(maxStoredTextLength * 2);
  expect(JSON.stringify(events).length).toBeLessThan(maxStoredTextLength * 2);
});
