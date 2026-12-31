import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
  type MockInstance,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type ContainerActivity,
  ContainerActivityService,
} from './container-activity.service';

const activity: ContainerActivity = {
  action: 'exec',
  outcome: 'failed',
  exitCode: 2,
  containerId: 'a'.repeat(64),
  containerName: 'db',
  userId: 'owner',
  workflowName: 'Nightly',
  runId: 'run-1',
  at: '2026-12-23T02:00:00.000Z',
};
const service = new ContainerActivityService(
  new ConfigService({
    app: { webInternalUrl: 'http://web.test', sharedSecret: 'test-secret' },
  }),
);
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('the activity of containers', () => {
  let warn: MockInstance;
  let send: MockInstance<typeof fetch>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    send = vi.spyOn(globalThis, 'fetch');
  });

  it('goes to web with the shared secret', async () => {
    send.mockResolvedValue(new Response(null, { status: 204 }));
    service.report(activity);
    await settled();
    const [url, init] = send.mock.calls[0];
    expect(String(url)).toBe('http://web.test/api/internal/docker/activity');
    expect(JSON.parse(init!.body as string)).toEqual(activity);
    expect(init!.headers).toMatchObject({
      'x-orchestrator-secret': 'test-secret',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('never fails the step when web does not take it', async () => {
    send.mockResolvedValueOnce(new Response(null, { status: 503 }));
    send.mockRejectedValueOnce(new Error('refused'));
    service.report(activity);
    service.report(activity);
    await settled();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
