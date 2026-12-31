import { describe, it, expect, vi } from 'vitest';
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

  describe('a stored type nobody registers', () => {
    it('fails the run with a clear message', async () => {
      const { registry } = createRegistry();
      await expect(registry.run('gone', null, 'Old task')).rejects.toThrow(
        'The scheduled task action "gone" is not available in this version.',
      );
    });
  });

  describe('a feature-gated action', () => {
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
});
