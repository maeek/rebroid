import type { FastifyBaseLogger } from 'fastify';
import { PinoNestLogger } from './pino-nest-logger';

function createLogger() {
  const info = jest.fn();
  const child = { info } as unknown as FastifyBaseLogger;
  const parent = {
    child: jest.fn(() => child),
  } as unknown as FastifyBaseLogger;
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

  it('keeps the logger context over a param with the same name', () => {
    const { logger, info } = createLogger();

    logger.log('ready', { context: 'spoofed' }, 'Bootstrap');

    expect(info).toHaveBeenCalledWith(
      { context: 'Bootstrap', stack: undefined },
      'ready',
    );
  });
});
