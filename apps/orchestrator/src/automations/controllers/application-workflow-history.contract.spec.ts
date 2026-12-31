import { it, expect, vi } from 'vitest';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { AutomationRunDetailsService } from '../services/automation-run-details.service';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';
import { AutomationRunsController } from './automation-runs.controller';

it('validates the app workflow history and run detail routes', async () => {
  const service = {
    listApplicationWorkflowRuns: vi
      .fn()
      .mockResolvedValue({ items: [], total: 0, pageSize: 10 }),
    getApplicationWorkflowRun: vi.fn().mockResolvedValue({ id: 'run' }),
  };
  const app = await serveControllers({
    controllers: [AutomationRunsController],
    providers: [
      { provide: AutomationRunHistoryService, useValue: service },
      { provide: AutomationRunDetailsService, useValue: {} },
    ],
    prefix: 'api/v1',
  });
  try {
    const path = '/api/v1/automations/runs/history';
    const scope = 'ownerUserId=owner&targetDeviceId=app';
    const response = await app.inject({
      url: `${path}?${scope}&page=2&pageSize=10&q=inventory`,
    });
    expect(response.statusCode).toBe(200);
    expect(service.listApplicationWorkflowRuns).toHaveBeenCalledWith({
      ownerUserId: 'owner',
      targetDeviceId: 'app',
      page: 2,
      pageSize: 10,
      q: 'inventory',
    });
    expect(
      (await app.inject({ url: `${path}?${scope}&pageSize=101` })).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ url: `${path}/invalid?${scope}` })).statusCode,
    ).toBe(400);
    const runId = '76e85cb0-135b-4ca0-9782-bcb7233b4672';
    expect(
      (await app.inject({ url: `${path}/${runId}?${scope}` })).statusCode,
    ).toBe(200);
    expect(service.getApplicationWorkflowRun).toHaveBeenCalledWith(
      { ownerUserId: 'owner', targetDeviceId: 'app' },
      runId,
    );
    await app.inject({ url: `${path}?${scope}&targetHostId=lab` });
    expect(service.listApplicationWorkflowRuns).toHaveBeenLastCalledWith({
      ownerUserId: 'owner',
      targetDeviceId: 'app',
      targetHostId: 'lab',
    });
  } finally {
    await app.close();
  }
});
