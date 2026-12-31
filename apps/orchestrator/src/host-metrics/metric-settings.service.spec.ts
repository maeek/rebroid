import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { MetricSettings } from '@rebroid/core/contracts/metrics';
import type { AgentMetricsService } from './agent-metrics.service';
import { MetricSettingsService } from './metric-settings.service';

const chosen: MetricSettings = {
  keepHistory: true,
  sampleSeconds: 60,
  retentionDays: 30,
};

describe('MetricSettingsService', () => {
  const configure = vi.fn();
  const updateMetricSettings = vi.fn();
  let service: MetricSettingsService;
  let changed: (settings: MetricSettings | undefined) => void;
  const start = async (saved?: MetricSettings) => {
    service = new MetricSettingsService(
      { getOrThrow: () => 14 } as unknown as ConfigService,
      {
        subscribeMetricSettings: (listener) => {
          changed = listener;
          listener(saved);
          return Promise.resolve(() => undefined);
        },
        updateMetricSettings,
      },
      { configure, hostsBehind: () => [] } as unknown as AgentMetricsService,
    );
    await service.onModuleInit();
  };

  beforeEach(() => {
    vi.resetAllMocks();
    configure.mockResolvedValue(undefined);
  });

  it('measures as the environment says until something is saved, and tells no agent', async () => {
    await start();
    expect(service.state()).toEqual({
      keepHistory: true,
      sampleSeconds: 30,
      retentionDays: 14,
      hostsBehind: [],
    });
    expect(configure).not.toHaveBeenCalled();
  });

  it('tells the agents what was saved, once', async () => {
    await start(chosen);
    expect(service.current()).toEqual(chosen);
    // Another setting of the same file was saved.
    changed({ ...chosen });
    expect(configure).toHaveBeenCalledTimes(1);
  });

  it('answers after the agents were told', async () => {
    await start();
    let finish = () => undefined as void;
    configure.mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    updateMetricSettings.mockImplementation((next: MetricSettings) => {
      changed(next);
      return Promise.resolve();
    });
    const answer = vi.fn();
    const saving = service.update(chosen).then(answer);
    await new Promise(setImmediate);
    expect(answer).not.toHaveBeenCalled();
    finish();
    await saving;
    expect(answer).toHaveBeenCalledWith({ ...chosen, hostsBehind: [] });
  });
});
