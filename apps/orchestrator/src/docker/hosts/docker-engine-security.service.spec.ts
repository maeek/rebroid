import { Logger } from '@nestjs/common';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import {
  fakeEnginePorts,
  seededEngineState,
} from '@rebroid/engine-adapter/testing';
import { describe, expect, it, vi } from 'vitest';
import { DockerEngineSecurityService } from './docker-engine-security.service';

const far = { id: 'far', name: 'rack-2', isLocal: false };
const own = { id: 'local', name: 'This host', isLocal: true };

const open = (isOn = true) => {
  const { ports } = fakeEnginePorts({
    hostId: 'far',
    state: seededEngineState(),
  });
  const remote = vi.fn<(hostId: string) => unknown>(() => ({ ports }));
  const service = new DockerEngineSecurityService(
    { list: async () => [own, far], remote } as never,
    { isEnabled: () => isOn } as never,
  );
  return { ports, remote, service };
};

describe('DockerEngineSecurityService', () => {
  it('asks the agent of every other host', async () => {
    const { service } = open();
    await expect(service.otherHosts()).resolves.toEqual([
      {
        id: 'far',
        name: 'rack-2',
        answers: true,
        security: expect.objectContaining({
          kernelVersion: '7.0.0',
          kernel: expect.objectContaining({ release: '7.0.0' }),
        }),
      },
    ]);
  });

  it('tells an agent that is too old from one that is away', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    const { ports, remote, service } = open();
    ports.system.security = async () => {
      throw new EngineError('unsupported');
    };
    await expect(service.otherHosts()).resolves.toEqual([
      { id: 'far', name: 'rack-2', answers: true, security: null },
    ]);
    remote.mockImplementation(() => {
      throw new EngineError('unavailable');
    });
    await expect(service.otherHosts()).resolves.toEqual([
      { id: 'far', name: 'rack-2', answers: false, security: null },
    ]);
  });

  it('asks none while Docker is off', async () => {
    const { remote, service } = open(false);
    await expect(service.otherHosts()).resolves.toEqual([]);
    expect(remote).not.toHaveBeenCalled();
  });
});
