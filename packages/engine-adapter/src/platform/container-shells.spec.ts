import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { unknownShellUser } from '../contracts/engine-ports';
import type { LocalEngine } from '../engine/local-engine';
import { fakeContainer, fakeEngineGuard } from '../testing';
import { ContainerShells } from './container-shells';

const startedAt = '2026-12-13T12:00:00.123456789Z';
const shellId = '8d1d4f7e-3c1a-4c55-9a57-1f0f3f1c2b01';
const request = { shellId, startedAt, user: null };

const setup = (labels: Record<string, string> = {}) => {
  const container = fakeContainer({ name: 'db', labels });
  Object.assign(container.State, { Running: true, StartedAt: startedAt });
  const stream = new PassThrough();
  const shell = {
    start: vi.fn(async () => stream),
    resize: vi.fn(async () => {}),
    inspect: vi.fn(async () => ({ Running: false, ExitCode: 130 })),
  };
  const exec = vi.fn(async (_options: { User?: string }) => shell);
  const engine = {
    streamDocker: {
      getContainer: () => ({ inspect: async () => container, exec }),
    },
  } as unknown as LocalEngine;
  const ref = { hostId: 'host-1', id: container.Id };
  return {
    shells: new ContainerShells(engine, fakeEngineGuard),
    container,
    stream,
    shell,
    exec,
    ref,
  };
};

describe('ContainerShells', () => {
  beforeEach(() => vi.useRealTimers());

  it('ends the shell with its stream, and keeps the exit code for a while', async () => {
    const { shells, ref, shell } = setup();
    const stream = await shells.open(ref, request, undefined);
    await shells.resize(ref, shellId, { cols: 80, rows: 24 });
    expect(shell.resize).toHaveBeenCalledWith(
      expect.objectContaining({ w: 80, h: 24 }),
    );

    // As when the link of the agent breaks.
    stream.destroy();
    await vi.waitFor(() => expect(shell.inspect).toHaveBeenCalled());
    await expect(shells.close(ref, shellId)).resolves.toEqual({
      exitCode: 130,
    });
    expect(shell.inspect).toHaveBeenCalledTimes(1);
  });

  it('counts only the shells that have not ended', async () => {
    const { shells, ref, shell } = setup();
    const open = (number: number) =>
      shells.open(ref, { ...request, shellId: `shell-${number}` }, undefined);
    shell.start.mockImplementation(async () => new PassThrough());
    const streams = await Promise.all(
      Array.from({ length: 16 }, (_, n) => open(n)),
    );
    await expect(open(16)).rejects.toMatchObject({ kind: 'refused' });
    streams[0].destroy();
    await vi.waitFor(() => expect(shell.inspect).toHaveBeenCalled());
    await expect(open(16)).resolves.toBeDefined();
  });

  it('opens none in what the guard keeps, or in another run', async () => {
    const managed = setup({
      'com.rebroid.managed': 'true',
      'com.rebroid.application-id': 'one',
      'com.rebroid.kind': 'guarded',
    });
    await expect(
      managed.shells.open(managed.ref, request, undefined),
    ).rejects.toMatchObject({ kind: 'refused' });
    expect(managed.exec).not.toHaveBeenCalled();

    const { shells, ref, exec } = setup();
    await expect(
      shells.open(
        ref,
        { ...request, startedAt: '2026-12-13T11:00:00Z' },
        undefined,
      ),
    ).rejects.toMatchObject({ kind: 'conflict' });
    expect(exec).not.toHaveBeenCalled();
  });

  it('says that there is no such user, and can be asked again', async () => {
    const { shells, ref, exec } = setup();
    exec.mockRejectedValueOnce(
      new Error('unable to find user ghost: no matching entries in passwd'),
    );
    await expect(
      shells.open(ref, { ...request, user: 'ghost' }, undefined),
    ).rejects.toMatchObject({ kind: 'refused', message: unknownShellUser });
    await expect(shells.open(ref, request, undefined)).resolves.toBeDefined();
  });

  it('knows a shell only with its container', async () => {
    const { shells, ref, shell } = setup();
    await shells.open(ref, request, undefined);
    const other = { ...ref, id: 'f'.repeat(64) };
    await expect(shells.close(other, shellId)).rejects.toMatchObject({
      kind: 'not-found',
    });
    expect(shell.inspect).not.toHaveBeenCalled();
  });
});
