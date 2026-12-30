import { PassThrough } from 'node:stream';
import {
  type AgentAccess,
  AgentLinkError,
  type AgentSession,
  type AgentStatus,
  OperationFailedError,
} from '@rebroid/agent-protocol';
import { EngineError } from '../contracts/engine-error';
import type { EngineInfo } from '../contracts/engine-ports';
import { fakeEnginePorts } from '../testing';
import type { EngineFrame } from './engine-frames';
import { RemoteEngineHost } from './remote-engine-host';

const info: EngineInfo = {
  name: 'far',
  serverVersion: '29.1.0',
  operatingSystem: null,
  architecture: null,
  kernelVersion: null,
  cpus: 4,
  memoryBytes: null,
};
const connected: EngineFrame = { type: 'engine', state: 'connected', info };
const db = { hostId: 'h1', id: 'db' };

/** The link to the host's agent, whose status a test sets. */
class FakeAgents implements AgentAccess {
  accepted: string | null = null;
  #listener: (status: AgentStatus) => void = () => undefined;

  accept(hostId: string, listener: (status: AgentStatus) => void): () => void {
    this.accepted = hostId;
    this.#listener = listener;
    listener({ status: 'connecting' });
    return () => {
      this.accepted = null;
      this.#listener = () => undefined;
    };
  }

  tell(status: AgentStatus): void {
    this.#listener(status);
  }

  connect(session: AgentSession): void {
    this.tell({ status: 'connected', session, duplicate: null });
  }
}

/** A session whose answers and feed a test writes. */
const scriptedSession = (services = ['libvirt', 'engine']) => {
  const feeds: {
    frame(frame: unknown): void;
    closed(): void;
    ended: boolean;
  }[] = [];
  const session = {
    version: 'v1',
    address: '127.0.0.1',
    operations: null,
    services,
    call: jest.fn<
      ReturnType<AgentSession['call']>,
      Parameters<AgentSession['call']>
    >(),
    openDuplex: jest.fn<
      ReturnType<AgentSession['openDuplex']>,
      Parameters<AgentSession['openDuplex']>
    >(),
    upload: jest.fn<
      ReturnType<AgentSession['upload']>,
      Parameters<AgentSession['upload']>
    >(),
    watch: (
      name: string,
      handlers: Parameters<AgentSession['watch']>[1],
    ): (() => void) => {
      expect(name).toBe('engine.feed');
      const feed = { ...handlers, ended: false };
      feeds.push(feed);
      return () => {
        feed.ended = true;
      };
    },
  } satisfies AgentSession;
  const send = (...frames: unknown[]) => {
    for (const frame of frames) feeds.at(-1)?.frame(frame);
  };
  return { session, feeds, send };
};

describe(RemoteEngineHost.name, () => {
  let agents: FakeAgents;
  let host: RemoteEngineHost;
  let states: string[];
  let { session, feeds, send } = scriptedSession();

  beforeEach(() => {
    jest.useFakeTimers();
    ({ session, feeds, send } = scriptedSession());
    agents = new FakeAgents();
    host = new RemoteEngineHost('h1', agents);
    states = [];
    host.subscribe(({ state }) => states.push(state));
  });

  afterEach(() => {
    host.stop();
    jest.useRealTimers();
  });

  const connect = () => {
    host.start();
    agents.connect(session);
    send(connected);
    states = [];
  };
  const reason = () => {
    const state = host.state();
    return 'reason' in state ? state.reason.code : undefined;
  };

  describe('its state', () => {
    it('is disabled and refuses calls until it is started', async () => {
      expect(host.state()).toEqual({ state: 'disabled' });
      expect(agents.accepted).toBeNull();
      await expect(host.ports.containers.list('h1')).rejects.toMatchObject({
        kind: 'unavailable',
      });
    });

    it.each([
      ['not-enrolled', 'not-enrolled', undefined, 'unavailable'],
      ['connecting', 'connecting', undefined, 'unavailable'],
      ['disconnected', 'unreachable', 'agent-disconnected', 'unavailable'],
      ['incompatible', 'unsupported', 'agent-incompatible', 'unsupported'],
      [
        'link-unavailable',
        'unreachable',
        'agent-link-unavailable',
        'unavailable',
      ],
    ] as const)(
      'with an agent that is %s is %s',
      async (status, state, code, kind) => {
        host.start();
        agents.tell({ status });
        expect(host.state()).toMatchObject({ state });
        expect(reason()).toBe(code);
        await expect(host.ports.containers.stop(db)).rejects.toMatchObject({
          kind,
        });
      },
    );

    it('is unsupported with an agent that serves no engine', async () => {
      const older = scriptedSession(['libvirt']);
      host.start();
      agents.connect(older.session);
      expect(host.state()).toMatchObject({ state: 'unsupported' });
      expect(reason()).toBe('not-served');
      await expect(host.ports.containers.list('h1')).rejects.toMatchObject({
        kind: 'unsupported',
      });
      expect(older.session.call).not.toHaveBeenCalled();
      expect(older.feeds).toEqual([]);

      agents.connect(session);
      expect(host.state()).toEqual({ state: 'connecting' });
      send(connected);
      expect(host.state()).toMatchObject({ state: 'connected' });
    });

    it('is what the agent says of the engine', () => {
      host.start();
      agents.connect(session);
      expect(host.state()).toEqual({ state: 'connecting' });
      const message = `Down\n${'x'.repeat(400)}`;
      send({ type: 'engine', state: 'unreachable', message });
      expect(host.state()).toMatchObject({
        state: 'unreachable',
        reason: {
          code: 'engine-unavailable',
          message: `Down ${'x'.repeat(295)}`,
        },
      });
      send(connected);
      const { since } = host.state() as { since: Date };
      expect(host.state()).toEqual({ state: 'connected', since, info });
      jest.advanceTimersByTime(1_000);
      send(connected, {
        ...connected,
        info: { ...info, serverVersion: '30.0.0' },
      });
      expect(host.state()).toMatchObject({
        since,
        info: { serverVersion: '30.0.0' },
      });
      expect(states).toEqual([
        'connecting',
        'unreachable',
        'connected',
        'connected',
      ]);
    });

    it('follows its agent from one session to the next', () => {
      connect();
      agents.tell({ status: 'disconnected' });
      expect(feeds[0].ended).toBe(true);
      const { since } = host.state() as { since: Date };
      const next = scriptedSession();
      jest.advanceTimersByTime(1_000);
      agents.connect(next.session);
      expect(host.state()).toMatchObject({ state: 'unreachable', since });
      next.send(connected);
      expect(states).toEqual(['unreachable', 'connected']);

      host.stop();
      expect(agents.accepted).toBeNull();
      expect(next.feeds[0].ended).toBe(true);
      expect(host.state()).toEqual({ state: 'disabled' });
    });

    it('keeps the feed when a second agent was refused', () => {
      connect();
      const duplicate = { at: new Date(), address: '10.0.0.9' };
      agents.tell({ status: 'connected', session, duplicate });
      expect(feeds).toHaveLength(1);
      expect(states).toEqual([]);
    });

    it('stays disabled when a listener stops it on a loss', () => {
      connect();
      host.subscribe(({ state }) => {
        if (state === 'unreachable') host.stop();
      });
      agents.connect(scriptedSession().session);
      expect(host.state()).toEqual({ state: 'disabled' });
      jest.advanceTimersByTime(60_000);
      expect(feeds).toHaveLength(1);
    });

    it('goes on when a listener throws', () => {
      host.subscribe(() => {
        throw new Error('broken');
      });
      connect();
      expect(host.state().state).toBe('connected');
    });
  });

  describe('its feed', () => {
    it.each([
      undefined,
      'text',
      { type: 'engine', state: 'connected', info: { name: 1 } },
      { type: 'engine', state: 'exploded' },
      { type: 'changed', topics: ['container', 'secret'] },
      { type: 'changed' },
    ])('ends with a line of a wrong form: %j', (line) => {
      connect();
      send(line);
      expect(feeds[0].ended).toBe(true);
      expect(host.state()).toMatchObject({ state: 'unreachable' });
      expect(reason()).toBe('protocol-error');
      send(connected);
      expect(states).toEqual(['unreachable']);
    });

    it('may say what this version does not know', () => {
      connect();
      send({ type: 'news', text: 'x' });
      expect(states).toEqual([]);
    });

    it('is opened again after 1, 2, 4 ... 30 s, and after 1 s once it lasted', () => {
      connect();
      for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
        const opened = feeds.length;
        feeds.at(-1)?.closed();
        expect(reason()).toBe('connection-lost');
        jest.advanceTimersByTime(seconds * 1_000 - 1);
        expect(feeds).toHaveLength(opened);
        jest.advanceTimersByTime(1);
        expect(feeds).toHaveLength(opened + 1);
      }
      send(connected);
      jest.advanceTimersByTime(30_000);
      const opened = feeds.length;
      feeds.at(-1)?.closed();
      jest.advanceTimersByTime(1_000);
      expect(feeds).toHaveLength(opened + 1);
    });

    it('is not opened again after the link was lost or the host stopped', () => {
      connect();
      feeds[0].closed();
      agents.tell({ status: 'disconnected' });
      jest.advanceTimersByTime(60_000);
      expect(feeds).toHaveLength(1);

      agents.connect(session);
      feeds[1].closed();
      host.stop();
      jest.advanceTimersByTime(60_000);
      expect(feeds).toHaveLength(2);
    });
  });

  describe('its calls', () => {
    const link = (kind: AgentLinkError['kind']) => new AgentLinkError(kind);

    it.each([
      ['not-connected', 'unavailable', 'unavailable'],
      ['lost', 'connection-lost', 'connection-lost'],
      ['timeout', 'timeout', 'timeout'],
      ['unsupported', 'unsupported', 'unsupported'],
      ['rejected', 'failed', 'failed'],
      ['unusable', 'failed', 'connection-lost'],
    ] as const)(
      'that the link fails with %s fail a read with %s and a change with %s, and are sent once',
      async (problem, read, change) => {
        connect();
        session.call.mockRejectedValue(link(problem));
        const { list, remove } = host.ports.containers;
        await expect(list('h1')).rejects.toMatchObject({ kind: read });
        await expect(remove(db, { force: true })).rejects.toMatchObject({
          kind: change,
        });
        expect(session.call.mock.calls.map(([name]) => name)).toEqual([
          'engine.containers.list',
          'engine.containers.remove',
        ]);
      },
    );

    it('fail with what the agent says', async () => {
      connect();
      session.call.mockRejectedValue(
        new OperationFailedError({
          type: 'engine',
          kind: 'refused',
          message: 'Not\nthis one.',
        }),
      );
      const error = await host.ports.containers
        .stop(db)
        .catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(EngineError);
      expect(error).toMatchObject({
        kind: 'refused',
        message: 'Not this one.',
      });
    });

    it('take only answers of the right form', async () => {
      connect();
      session.call.mockResolvedValue({ result: { id: 7 }, offsetMs: 0 });
      await expect(
        host.ports.containers.changeTarget(db),
      ).rejects.toMatchObject({ kind: 'failed' });
      await expect(host.ports.networks.detach(db, 'web')).rejects.toMatchObject(
        { kind: 'connection-lost' },
      );
    });

    it('drop a host an answer names and keep the words of the engine', async () => {
      connect();
      const [row] = await fakeEnginePorts().ports.networks.list('local');
      const labels = { hostId: 'mine' };
      session.call.mockResolvedValue({
        result: [{ ...row, labels, hostId: 'h2' }],
        offsetMs: 0,
      });
      await expect(host.ports.networks.list('h1')).resolves.toStrictEqual([
        { ...row, labels },
      ]);
    });

    it('are not sent for a caller that gave up', async () => {
      connect();
      const why = new Error('Closed the page.');
      await expect(
        host.ports.containers.stop(db, AbortSignal.abort(why)),
      ).rejects.toBe(why);
      expect(session.call).not.toHaveBeenCalled();
    });

    describe('for a log', () => {
      const open = async (signal?: AbortSignal) => {
        connect();
        const far = new PassThrough();
        session.openDuplex.mockResolvedValue(far);
        const { stream, transport } = await host.ports.containers.openLogs(
          db,
          { tail: 1, sinceSeconds: null },
          signal,
        );
        expect(transport).toBe('agent');
        const failed = new Promise((resolve) => stream.once('error', resolve));
        return { far, failed };
      };

      it('end when the caller gives up', async () => {
        const caller = new AbortController();
        const { far, failed } = await open(caller.signal);
        const why = new Error('Closed the page.');
        caller.abort(why);
        await expect(failed).resolves.toBe(why);
        expect(far.destroyed).toBe(true);
      });

      it('fail with an error of the ports when the link is lost', async () => {
        const { far, failed } = await open();
        far.destroy(link('lost'));
        await expect(failed).resolves.toMatchObject({
          name: 'EngineError',
          kind: 'connection-lost',
        });
      });
    });
  });

  describe('its inventory', () => {
    const lists = () =>
      session.call.mock.calls.filter(([name]) => name.endsWith('.list')).length;

    beforeEach(() => {
      connect();
      session.call.mockImplementation(async (name) => ({
        result: name.endsWith('.list') ? [] : undefined,
        offsetMs: 0,
      }));
    });

    it('answers from memory until the feed says that the list changed', async () => {
      await host.inventory.listNetworks();
      jest.advanceTimersByTime(20_000);
      send({ type: 'changed', topics: ['container'] });
      await host.inventory.listNetworks();
      expect(lists()).toBe(1);
      send({ type: 'changed', topics: ['network'] });
      await host.inventory.listNetworks();
      expect(lists()).toBe(2);
    });

    it('reads again after a change from here, also one that failed', async () => {
      await host.inventory.listNetworks();
      await host.ports.networks.remove(db);
      await host.inventory.listNetworks();
      expect(lists()).toBe(2);

      session.call.mockRejectedValueOnce(link());
      await expect(host.ports.networks.remove(db)).rejects.toThrow();
      await host.inventory.listNetworks();
      expect(lists()).toBe(3);
    });

    it('trusts nothing it read during an earlier feed', async () => {
      await host.inventory.listNetworks();
      feeds[0].closed();
      jest.advanceTimersByTime(1_000);
      send(connected);
      await host.inventory.listNetworks();
      expect(lists()).toBe(2);
    });

    it('sums up the managed containers', async () => {
      const { ports } = fakeEnginePorts();
      const result = await ports.containers.list('local');
      session.call.mockResolvedValue({ result, offsetMs: 0 });
      const managed = await host.inventory.listManagedContainers();
      expect(managed.map(({ name }) => name)).toEqual(['machine', 'guarded']);
    });

    const link = () => new AgentLinkError('lost');
  });
});
