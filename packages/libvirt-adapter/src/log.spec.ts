import { adapterLogger, useAdapterLog } from './log';

it('writes nothing until it has a log, then sends every line there with its context', () => {
  const logger = adapterLogger('LibvirtHost[a]');
  logger.warn('before');
  const log = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  useAdapterLog(log);
  logger.warn('after');
  expect(log.warn.mock.calls).toEqual([
    ['after', { context: 'LibvirtHost[a]' }],
  ]);
});
