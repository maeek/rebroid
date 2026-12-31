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
import { DockerTerminalActivityService } from './docker-terminal-activity.service';

const terminal = {
  terminalId: '4f2b7e0e-6a4f-4a43-9b6e-2f2d0b1c9a11',
  userId: 'user-1',
  containerId: 'c'.repeat(64),
  containerName: 'pixel',
};
const service = new DockerTerminalActivityService(
  new ConfigService({
    app: { webInternalUrl: 'http://web.test', sharedSecret: 'test-secret' },
  }),
);

describe(DockerTerminalActivityService.name, () => {
  let warn: MockInstance;
  let send: MockInstance<typeof fetch>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    send = vi.spyOn(globalThis, 'fetch');
  });

  it('fails an opening that web did not store', async () => {
    send.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(service.opened(terminal)).rejects.toThrow('HTTP 500');
    send.mockRejectedValueOnce(new Error('refused'));
    await expect(service.opened(terminal)).rejects.toThrow('refused');
  });

  it('only logs a refusal or an end that web did not store', async () => {
    send.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await service.refused(terminal, 'limit');
    send.mockRejectedValueOnce(new Error('refused'));
    await service.closed(terminal, 'shell_exited', 1);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
