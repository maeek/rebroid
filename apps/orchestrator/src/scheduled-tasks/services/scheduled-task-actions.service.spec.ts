import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ScheduledTaskActionContribution } from '../contracts/scheduled-task-actions.port';
import { withRetention } from '../contracts/scheduled-task-retention-payload';
import { ScheduledTaskActionsService } from './scheduled-task-actions.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

// A flag key the registry accepts; the fake decides whether it is on.
const gate = 'feature.ocr' as const;

const createRegistry = (enabled = true) => {
  const state = { enabled, setupPending: false };
  const features = {
    isEnabled: vi.fn(() => state.enabled),
    isUsageSetupPending: () => state.setupPending,
    assertEnabled: vi.fn(() => {
      if (!state.enabled) throw new FeatureDisabledException(gate);
    }),
  } as unknown as FeatureFlagsService;
  const { log, jobs } = jobLogRecorder();
  return {
    state,
    jobs,
    registry: new ScheduledTaskActionsService(features, log),
  };
};

const action = (
  patch: Partial<ScheduledTaskActionContribution> = {},
): ScheduledTaskActionContribution => ({
  type: 'demo',
  label: 'Demo',
  description: 'A demo action.',
  capability: gate,
  run: vi.fn(async () => ({ done: true })),
  ...patch,
});

describe('scheduled task action registry', () => {
  it('lists registered actions with what the console shows of them only', () => {
    const { registry } = createRegistry();
    registry.register(action({ type: 'a', label: 'A', description: 'First.' }));
    registry.register(
      action({ type: 'b', label: 'B', description: 'Second.' }),
    );
    expect(registry.listActions()).toEqual([
      { type: 'a', label: 'A', description: 'First.', capability: gate },
      { type: 'b', label: 'B', description: 'Second.', capability: gate },
    ]);
  });

  it('holds only the actions that wait for the setup, and only until it is done', () => {
    const { registry, state } = createRegistry();
    registry.register(action({ type: 'asks', waitsForSetup: true }));
    registry.register(action({ type: 'cleans' }));
    state.setupPending = true;
    expect(registry.isHeldBySetup('asks')).toBe(true);
    expect(registry.isHeldBySetup('cleans')).toBe(false);
    expect(registry.isHeldBySetup('unknown')).toBe(false);
    state.setupPending = false;
    expect(registry.isHeldBySetup('asks')).toBe(false);
  });

  it('rejects a duplicate type or predefined key at registration', () => {
    const { registry } = createRegistry();
    const predefined = [
      {
        key: 'k',
        name: 'K',
        enabled: true,
        cronExpression: '0 1 * * *',
        payload: null,
      },
    ];
    registry.register(action({ predefined }));
    expect(() => registry.register(action())).toThrow('already registered');
    expect(() =>
      registry.register(action({ type: 'other', predefined })),
    ).toThrow('already registered');
  });

  it('runs an action with the stored payload and the task name', async () => {
    const { jobs, registry } = createRegistry();
    const run = vi.fn(async () => 'ok');
    registry.register(action({ run }));
    await expect(registry.run('demo', { a: 1 }, 'Nightly demo')).resolves.toBe(
      'ok',
    );
    expect(run).toHaveBeenCalledWith(
      { a: 1 },
      expect.objectContaining({ taskName: 'Nightly demo' }),
    );
    expect(jobs).toEqual([
      expect.objectContaining({
        taskName: 'Nightly demo',
        end: 'succeeded',
      }),
    ]);
  });

  it('normalizes a payload with the action and drops it without a normalizer', () => {
    const { registry } = createRegistry();
    registry.register(
      action({
        type: 'with',
        normalizePayload: (payload) => {
          if (payload?.n !== 1) throw new BadRequestException('n must be 1.');
          return { n: 1 };
        },
      }),
    );
    registry.register(action({ type: 'without' }));
    expect(registry.normalizePayload('with', { n: 1, extra: true })).toEqual({
      n: 1,
    });
    expect(() => registry.normalizePayload('with', { n: 2 })).toThrow(
      'n must be 1.',
    );
    expect(registry.normalizePayload('without', { n: 1 })).toBeNull();
  });

  it('collects predefined tasks with the type of the action that owns them', () => {
    const { registry } = createRegistry();
    const task = {
      key: 'daily',
      name: 'Daily',
      enabled: false,
      cronExpression: '0 1 * * *',
      payload: { x: 1 },
    };
    registry.register(action({ predefined: [task] }));
    registry.register(action({ type: 'plain' }));
    expect(registry.predefinedTasks()).toEqual([
      { ...task, actionType: 'demo' },
    ]);
  });

  describe('a stored type nobody registers', () => {
    it('fails the run with a clear message', async () => {
      const { registry } = createRegistry();
      await expect(registry.run('gone', null, 'Old task')).rejects.toThrow(
        'The scheduled task action "gone" is not available in this version.',
      );
    });

    it('cannot be saved', () => {
      const { registry } = createRegistry();
      expect(() => registry.normalizePayload('gone', null)).toThrow(
        BadRequestException,
      );
    });
  });

  describe('a feature-gated action', () => {
    it('is listed and runs while its feature is on', async () => {
      const { registry } = createRegistry(true);
      registry.register(action({ featureFlag: gate }));
      expect(registry.listActions()).toHaveLength(1);
      await expect(registry.run('demo', null, 'T')).resolves.toEqual({
        done: true,
      });
    });

    it('is hidden and its runs fail as feature disabled while the feature is off', async () => {
      const { registry } = createRegistry(false);
      const run = vi.fn();
      registry.register(action({ featureFlag: gate, run }));
      expect(registry.listActions()).toEqual([]);
      await expect(registry.run('demo', null, 'T')).rejects.toBeInstanceOf(
        FeatureDisabledException,
      );
      expect(run).not.toHaveBeenCalled();
    });

    it('refuses new payloads while off but lets the seeder prepare predefined ones', () => {
      const { registry } = createRegistry(false);
      registry.register(action({ featureFlag: gate }));
      expect(() => registry.normalizePayload('demo', null)).toThrow(
        FeatureDisabledException,
      );
      expect(
        registry.normalizePayload('demo', null, { allowDisabled: true }),
      ).toBeNull();
    });

    it('comes back when the feature is turned on again', () => {
      const { registry, state } = createRegistry(false);
      registry.register(action({ featureFlag: gate }));
      state.enabled = true;
      expect(registry.listActions()).toHaveLength(1);
    });
  });
});

describe('retention payload helper', () => {
  const cleanup = vi.fn();
  const { normalizePayload, run } = withRetention(30, cleanup);

  it.each([true, [1], -1, 3651])(
    'rejects invalid saved retention (%j) before cleanup',
    async (value) => {
      const payload = { retentionDays: value };
      expect(() => normalizePayload?.(payload)).toThrow(
        'retentionDays must be an integer',
      );
      await expect(async () =>
        run(payload, {
          taskName: 'T',
          job: jobLogRecorder().log.start({ kind: 'test' }),
        }),
      ).rejects.toThrow('retentionDays must be an integer');
      expect(cleanup).not.toHaveBeenCalled();
    },
  );

  it('uses the default and accepts numeric strings', async () => {
    expect(normalizePayload?.(null)).toEqual({ retentionDays: 30 });
    await run(
      { retentionDays: '5' },
      { taskName: 'T', job: jobLogRecorder().log.start({ kind: 'test' }) },
    );
    expect(cleanup).toHaveBeenCalledWith(5);
  });
});
