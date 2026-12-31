import { it, expect, vi } from 'vitest';
import { engineLogger, useEngineLog } from './log';

it('writes nothing until it has a log, then sends every line there with its context', () => {
  const logger = engineLogger('DockerOperationExecutor');
  logger.warn('before');
  const log = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  useEngineLog(log);
  logger.warn('after');
  expect(log.warn.mock.calls).toEqual([
    ['after', { context: 'DockerOperationExecutor' }],
  ]);
});
