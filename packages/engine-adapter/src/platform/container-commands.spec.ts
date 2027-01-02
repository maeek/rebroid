import { describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { commandReachesHost } from '../contracts/engine-ports';
import type { LocalEngine } from '../engine/local-engine';
import { fakeContainer, fakeEngineGuard } from '../testing';
import { ContainerCommands } from './container-commands';

const request = {
  command: ['backup'],
  user: null,
  workingDirectory: null,
  timeoutMs: 1_000,
};
const ownId = 'a'.repeat(64);

const printed = (text: string) => {
  const header = Buffer.alloc(8);
  header[0] = 1;
  header.writeUInt32BE(text.length, 4);
  return Buffer.concat([header, Buffer.from(text)]);
};

const setup = ({
  labels = {},
  mounts = [],
  running = true,
}: {
  labels?: Record<string, string>;
  mounts?: object[];
  running?: boolean;
} = {}) => {
  const container = fakeContainer({ name: 'db', labels, running });
  Object.assign(container, { Mounts: mounts });
  const own = {
    ...fakeContainer({ name: 'agent', id: ownId }),
    Mounts: [{ Type: 'bind', Source: '/srv/agent', Destination: '/data' }],
  };
  const command = {
    start: vi.fn(async () => Readable.from([printed('done')])),
    inspect: vi.fn(async () => ({ Running: false, ExitCode: 3 })),
  };
  const exec = vi.fn(async (_options: object) => command);
  const getContainer = (id: string) => ({
    inspect: async () => (id === ownId ? own : container),
    exec,
  });
  const engine = {
    docker: { getContainer },
    streamDocker: { getContainer },
    localSocketPath: '/var/run/docker.sock',
    read: (read: (signal: undefined) => unknown) => read(undefined),
    isDockerNotFound: () => false,
  } as unknown as LocalEngine;
  const commands = new ContainerCommands(engine, fakeEngineGuard, ownId);
  return {
    exec,
    command,
    run: () =>
      commands.run({ hostId: 'host-1', id: container.Id }, request, undefined),
  };
};

describe('ContainerCommands', () => {
  it('answers what the command printed, whatever its exit code', async () => {
    const { run, exec } = setup();
    await expect(run()).resolves.toMatchObject({
      exitCode: 3,
      stdout: 'done',
      outputIsText: true,
    });
    expect(exec).toHaveBeenCalledWith(
      expect.objectContaining({ Cmd: ['backup'], Privileged: false }),
    );
  });

  it.each([
    ['the host', { Type: 'bind', Source: '/etc', Destination: '/etc' }],
    [
      'the data of the agent',
      { Type: 'bind', Source: '/srv', Destination: '/srv' },
    ],
  ])('runs none in a container that leads to %s', async (_what, mount) => {
    const { run, exec } = setup({ mounts: [mount] });
    await expect(run()).rejects.toMatchObject({
      kind: 'refused',
      message: commandReachesHost,
    });
    expect(exec).not.toHaveBeenCalled();
  });

  it('runs none in what the guard keeps, or in a container that is off', async () => {
    const guarded = setup({
      labels: {
        'com.rebroid.managed': 'true',
        'com.rebroid.application-id': 'one',
        'com.rebroid.kind': 'guarded',
      },
    });
    await expect(guarded.run()).rejects.toMatchObject({ kind: 'refused' });
    const off = setup({ running: false });
    await expect(off.run()).rejects.toMatchObject({ kind: 'conflict' });
    expect(guarded.exec).not.toHaveBeenCalled();
    expect(off.exec).not.toHaveBeenCalled();
  });

  it('tells a command that did not start from one that may still run', async () => {
    const never = setup();
    never.exec.mockRejectedValueOnce(
      new DOMException('Too late.', 'TimeoutError'),
    );
    await expect(never.run()).rejects.toMatchObject({ kind: 'unavailable' });
    const lost = setup();
    lost.command.start.mockRejectedValueOnce(
      Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
    );
    await expect(lost.run()).rejects.toMatchObject({ kind: 'connection-lost' });
  });
});
