import { it, expect, vi } from 'vitest';
import { adapterLogger, useAdapterLog } from './log';

it('writes nothing until it has a log, then sends every line there with its context', () => {
  const logger = adapterLogger('LibvirtHost[a]');
  logger.warn('before');
  const log = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  useAdapterLog(log);
  logger.warn('after');
  expect(log.warn.mock.calls).toEqual([
    ['after', { context: 'LibvirtHost[a]' }],
  ]);
});
