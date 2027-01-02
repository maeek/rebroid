import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { WebSocket } from '@fastify/websocket';
import { ConflictException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  EngineError,
  unknownShellUser,
} from '@rebroid/engine-adapter/contracts';
import { farHostId, openRemoteHost } from '../../hosts/testing/remote-host';
import type { AndroidAppsFacadeService } from '../../../android-apps/services/android-apps-facade.service';
import type { DockerContainerLifecyclePort } from '../../../docker/contracts/docker-container-lifecycle.port';
import type { DockerHostsPort } from '../../../docker/contracts/docker-hosts.port';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import type { DockerTerminalActivityService } from './docker-terminal-activity.service';
import { DockerTerminalSessionService } from './docker-terminal-session.service';

const identity = { userId: 'user-1', accountSessionId: 'session-1' };
const target = {
  hostId: 'local',
  containerId: 'container-1',
  startedAt: 'started',
};

function setup({ hosts = {} as DockerHostsPort, hostId = 'local' } = {}) {
  let markReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    close: vi.fn(() => {
      socket.readyState = 2;
    }),
    ping: vi.fn(),
    send: vi.fn((frame: string) => {
      if (frame === JSON.stringify({ type: 'ready' })) markReady();
    }),
  });
  const stream = new PassThrough();
  const close = vi.fn().mockResolvedValue(0);
  const open = vi.fn().mockResolvedValue({ stream, close, resize: vi.fn() });
  const inspectContainer = vi.fn().mockResolvedValue({
    Id: target.containerId,
    Name: '/pixel',
    State: { StartedAt: target.startedAt, Running: true },
    Config: {
      Labels: {
        'com.rebroid.application-id': 'app-1',
        'com.rebroid.managed': 'true',
        'com.rebroid.component': 'runtime',
      },
    },
  });
  const withPlatformContainerTerminal = vi.fn(
    async (
      _app: string,
      _id: string,
      _started: string,
      _controller: AbortController,
      operation: () => Promise<void>,
    ) => operation(),
  );
  const readAccess = vi
    .fn()
    .mockResolvedValue({ ownService: false, hostAccess: null });
  const isEnabled = vi.fn().mockReturnValue(true);
  const activity = {
    opened: vi.fn().mockResolvedValue(undefined),
    refused: vi.fn().mockResolvedValue(undefined),
    closed: vi.fn().mockResolvedValue(undefined),
  };
  const service = new DockerTerminalSessionService(
    { open },
    { inspectContainer } as unknown as DockerContainerLifecyclePort,
    { withPlatformContainerTerminal } as unknown as AndroidAppsFacadeService,
    { isEnabled } as unknown as FeatureFlagsService,
    activity as unknown as DockerTerminalActivityService,
    { read: readAccess, markOwnServices: vi.fn() },
    hosts,
  );
  const reauthorize = vi.fn().mockResolvedValue({ state: 'granted', identity });
  return {
    socket,
    stream,
    open,
    close,
    inspectContainer,
    withPlatformContainerTerminal,
    readAccess,
    reauthorize,
    isEnabled,
    activity,
    ready,
    connect: (user?: string) =>
      service.connect(
        socket as unknown as WebSocket,
        { ...target, hostId, ...(user ? { user } : {}) },
        identity,
        reauthorize,
      ),
  };
}

describe('DockerTerminalSessionService', () => {
  beforeEach(() => vi.useFakeTimers());

  it('records who opened which container before the shell opens, and how it closed', async () => {
    const session = setup();
    let store!: () => void;
    session.activity.opened.mockReturnValue(
      new Promise<void>((resolve) => {
        store = resolve;
      }),
    );
    const connected = session.connect('shell');
    await vi.advanceTimersByTimeAsync(0);
    const terminal = {
      terminalId: expect.any(String),
      userId: 'user-1',
      containerId: 'container-1',
      containerName: 'pixel',
      containerUser: 'shell',
    };
    expect(session.activity.opened).toHaveBeenCalledWith(terminal);
    expect(session.open).not.toHaveBeenCalled();

    store();
    await session.ready;
    await vi.advanceTimersByTimeAsync(2_000);
    session.stream.end();
    await connected;
    expect(session.activity.closed).toHaveBeenCalledWith(
      terminal,
      'shell_exited',
      2_000,
    );
    expect(session.activity.closed).toHaveBeenCalledTimes(1);
    expect(session.activity.refused).not.toHaveBeenCalled();
  });

  it('opens no shell without its entry', async () => {
    const session = setup();
    session.activity.opened.mockRejectedValue(new Error('HTTP 500'));
    await session.connect();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.socket.close).toHaveBeenCalledWith(
      1011,
      'The terminal could not be recorded in the audit log.',
    );
    expect(session.activity.refused).toHaveBeenCalledWith(
      expect.anything(),
      'not_recorded',
    );
    expect(session.activity.closed).not.toHaveBeenCalled();
  });

  it('opens no shell for a browser that left while the entry was stored, and closes the entry', async () => {
    const session = setup();
    session.activity.opened.mockImplementation(async () => {
      session.socket.readyState = 3;
      session.socket.emit('close');
    });
    await session.connect();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.activity.closed).toHaveBeenCalledWith(
      expect.anything(),
      'disconnected',
      0,
    );
  });

  it('records the refusal of a third terminal of one person', async () => {
    const session = setup();
    const open = [session.connect(), session.connect()];
    await session.ready;
    await session.connect();
    expect(session.activity.refused).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', containerId: 'container-1' }),
      'limit',
    );
    expect(session.activity.opened).toHaveBeenCalledTimes(2);
    session.stream.end();
    await Promise.all(open);
  });

  it('opens no shell when nobody can say whether the account still may', async () => {
    const session = setup();
    session.reauthorize.mockResolvedValue({ state: 'unreachable' });
    await session.connect();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.socket.close).toHaveBeenCalledWith(
      1013,
      'Terminal access could not be checked.',
    );
    expect(session.activity.refused).toHaveBeenCalledWith(
      expect.anything(),
      'unverified',
    );
  });

  it('opens nothing while the Docker feature is off', async () => {
    const session = setup();
    session.isEnabled.mockReturnValue(false);
    await session.connect();
    expect(session.socket.close).toHaveBeenCalledWith(
      1008,
      'Docker administration is turned off.',
    );
    expect(session.inspectContainer).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [
      'another kind of machine',
      {
        'com.rebroid.managed': 'true',
        'com.rebroid.application-id': 'app-1',
        'com.rebroid.kind': 'container-workspace',
        'com.rebroid.component': 'runtime',
      },
    ],
    ['one of Rebroid’s own services', {}],
  ])('never opens %s', async (_case, labels) => {
    const session = setup();
    session.readAccess.mockResolvedValue({
      ownService: true,
      hostAccess: null,
    });
    session.inspectContainer.mockResolvedValue({
      Id: target.containerId,
      Name: '/other',
      State: { StartedAt: target.startedAt, Running: true },
      Config: { Labels: labels },
    });
    await session.connect();
    expect(session.socket.close).toHaveBeenCalledWith(
      1008,
      expect.stringMatching(/have no terminal/),
    );
    expect(session.withPlatformContainerTerminal).not.toHaveBeenCalled();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.activity.refused).toHaveBeenCalledWith(
      expect.objectContaining({ containerName: 'other' }),
      'unavailable',
    );
  });

  const ordinary = {
    Id: target.containerId,
    Name: '/web',
    State: { StartedAt: target.startedAt, Running: true },
    Config: { Labels: {} },
  };

  it('opens an ordinary container without a device', async () => {
    const session = setup();
    session.inspectContainer.mockResolvedValue(ordinary);
    const connected = session.connect('root');
    await session.ready;
    session.stream.end();
    await connected;
    expect(session.open).toHaveBeenCalledWith(
      target.containerId,
      target.startedAt,
      'root',
      expect.any(AbortSignal),
      'ordinary',
    );
    expect(session.withPlatformContainerTerminal).not.toHaveBeenCalled();
    expect(session.activity.opened).toHaveBeenCalledTimes(1);
  });

  it('opens nothing while Rebroid cannot tell its own containers', async () => {
    const session = setup();
    session.inspectContainer.mockResolvedValue(ordinary);
    session.readAccess.mockResolvedValue(null);
    await session.connect();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.activity.refused).toHaveBeenCalledWith(
      expect.anything(),
      'unavailable',
    );
  });

  it('opens nothing in a container that was started again', async () => {
    const session = setup();
    session.inspectContainer.mockResolvedValue({
      ...ordinary,
      State: { StartedAt: 'later', Running: true },
    });
    await session.connect();
    expect(session.socket.close).toHaveBeenCalledWith(
      1008,
      'This container is no longer running as it was.',
    );
    expect(session.open).not.toHaveBeenCalled();
  });

  it('explains that a device which is still starting cannot open a shell', async () => {
    const session = setup();
    session.withPlatformContainerTerminal.mockRejectedValue(
      new ConflictException({ code: 'application_state_changed' }),
    );
    await session.connect();
    expect(session.socket.close).toHaveBeenCalledWith(
      1011,
      'The device is not ready for a terminal yet. Try again once it is running.',
    );
    expect(session.open).not.toHaveBeenCalled();
  });

  it('reports an unknown container user without engine output', async () => {
    const session = setup();
    session.open.mockRejectedValue(
      new Error(
        'unable to find user nobody: no matching entries in passwd file',
      ),
    );
    await session.connect('nobody');
    expect(session.socket.close).toHaveBeenCalledWith(
      1011,
      'That user does not exist in this container.',
    );
  });

  it('reports failed process cleanup to the socket without a successful exit frame', async () => {
    const session = setup();
    session.close.mockRejectedValue(new Error('cleanup failed'));
    const connected = session.connect();
    await session.ready;
    session.stream.end();
    await connected;
    expect(session.socket.close).toHaveBeenCalledWith(
      1011,
      'Terminal process cleanup could not be verified.',
    );
    expect(session.socket.send.mock.calls).toEqual([
      [JSON.stringify({ type: 'ready' })],
    ]);
    expect(session.socket.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('of a container behind an agent', () => {
    const hostId = farHostId;
    const openFar = async (state: { managed?: boolean } = {}) => {
      const far = openRemoteHost();
      const stream = new PassThrough();
      const containers = {
        summary: vi.fn().mockResolvedValue({
          container: {
            id: target.containerId,
            names: ['db'],
            state: 'running',
            managed: state.managed ?? false,
          },
          startedAt: target.startedAt,
        }),
        openShell: vi.fn().mockResolvedValue({ stream, transport: 'agent' }),
        closeShell: vi.fn().mockResolvedValue({ exitCode: 3 }),
      };
      Object.assign(far.engine.ports.containers, containers);
      return { ...setup({ hosts: far.hosts, hostId }), containers, stream };
    };

    it('opens the shell there, records its host and ends it there', async () => {
      const session = await openFar();
      const connected = session.connect('app');
      await session.ready;
      expect(session.open).not.toHaveBeenCalled();
      expect(session.inspectContainer).not.toHaveBeenCalled();
      const [ref, { shellId, ...request }] =
        session.containers.openShell.mock.calls[0];
      expect(ref).toEqual({ hostId, id: target.containerId });
      expect(request).toEqual({ startedAt: target.startedAt, user: 'app' });
      expect(session.activity.opened).toHaveBeenCalledWith(
        expect.objectContaining({ hostId, containerName: 'db' }),
      );

      session.stream.end();
      await connected;
      expect(session.containers.closeShell).toHaveBeenCalledWith(ref, shellId);
      expect(session.socket.send).toHaveBeenLastCalledWith(
        JSON.stringify({ type: 'exit', code: 3 }),
      );
    });

    it('opens none in what a Rebroid manages there', async () => {
      const session = await openFar({ managed: true });
      await session.connect();
      expect(session.containers.openShell).not.toHaveBeenCalled();
      expect(session.socket.close).toHaveBeenCalledWith(
        1008,
        'A Rebroid manages this container, so it has no terminal.',
      );
    });

    it.each([
      [new EngineError('refused', unknownShellUser), 'user', unknownShellUser],
      [
        new EngineError('unsupported'),
        'unavailable',
        'The agent of this host is too old for this. Update it first.',
      ],
      [new EngineError('failed'), 'shell', expect.stringContaining('shell')],
    ] as const)(
      'says why the agent opened none: %s',
      async (error, reason, text) => {
        const session = await openFar();
        session.containers.openShell.mockRejectedValue(error);
        await session.connect('ghost');
        expect(session.socket.close).toHaveBeenCalledWith(1011, text);
        expect(session.activity.closed).toHaveBeenCalledWith(
          expect.objectContaining({ hostId }),
          reason,
          expect.any(Number),
        );
      },
    );
  });
});
