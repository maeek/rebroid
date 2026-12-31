import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type {
  LogLevelSettings,
  SavedLogLevels,
} from '../../settings/contracts/settings-ports';
import { LogLevelService } from './log-level.service';

const createSettings = (initial: SavedLogLevels = {}) => {
  let saved = initial;
  let listener: ((levels: SavedLogLevels) => void) | undefined;
  const settings: LogLevelSettings = {
    subscribeLogLevels: (next) => {
      listener = next;
      next(saved);
      return Promise.resolve(() => {
        listener = undefined;
      });
    },
    updateLogLevels: vi.fn((levels: SavedLogLevels) => {
      saved = { ...saved, ...levels };
      listener?.(saved);
      return Promise.resolve();
    }),
  };
  return settings;
};

describe('LogLevelService', () => {
  const previous = process.env.REBROID_LOG_LEVEL;

  beforeEach(() => {
    process.env.REBROID_LOG_LEVEL = 'warn';
  });

  afterAll(() => {
    process.env.REBROID_LOG_LEVEL = previous;
  });

  it('runs services without a saved level at the startup level', async () => {
    const service = new LogLevelService(createSettings({ web: 'debug' }));
    await service.onModuleInit();
    expect(service.snapshot()).toEqual({
      startupLevel: 'warn',
      services: [
        { service: 'orchestrator', level: 'warn' },
        { service: 'web', level: 'debug' },
        { service: 'display-sidecar', level: 'warn' },
        { service: 'external-adb', level: 'warn' },
      ],
    });
  });

  it('applies its own level to the HTTP logger and tells only the changed service', async () => {
    const log = { level: 'warn' };
    const service = new LogLevelService(createSettings(), {
      httpAdapter: { getInstance: () => ({ log }) },
    } as never);
    await service.onModuleInit();
    const display = vi.fn();
    const broker = vi.fn();
    service.subscribe('display-sidecar', display);
    service.subscribe('external-adb', broker);

    await expect(
      service.update([
        { service: 'orchestrator', level: 'debug' },
        { service: 'display-sidecar', level: 'error' },
      ]),
    ).resolves.toMatchObject({
      services: expect.arrayContaining([
        { service: 'orchestrator', level: 'debug' },
        { service: 'display-sidecar', level: 'error' },
      ]),
    });
    expect(log.level).toBe('debug');
    expect(display).toHaveBeenCalledWith('error');
    expect(broker).not.toHaveBeenCalled();
    expect(service.current('display-sidecar')).toBe('error');
  });

  it('refuses a service named twice without saving', async () => {
    const settings = createSettings();
    const service = new LogLevelService(settings);
    await service.onModuleInit();
    await expect(
      service.update([
        { service: 'web', level: 'debug' },
        { service: 'web', level: 'info' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(settings.updateLogLevels).not.toHaveBeenCalled();
  });
});
