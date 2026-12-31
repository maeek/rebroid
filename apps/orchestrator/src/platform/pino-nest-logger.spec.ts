import { describe, it, expect, vi } from 'vitest';
import type { FastifyBaseLogger } from 'fastify';
import { PinoNestLogger } from './pino-nest-logger';

function createLogger() {
  const info = vi.fn();
  const parent = { info } as unknown as FastifyBaseLogger;
  return { logger: new PinoNestLogger(parent), info };
}

describe('PinoNestLogger', () => {
  it('writes structured params as fields of the same entry', () => {
    const { logger, info } = createLogger();

    logger.log('device started', { deviceId: 'abc' }, 'Devices');

    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      { deviceId: 'abc', context: 'Devices', stack: undefined },
      'device started',
    );
  });
});
