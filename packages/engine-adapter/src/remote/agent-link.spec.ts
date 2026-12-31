import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { AgentLog, AgentService } from '@rebroid/agent-protocol';
import { silentLog } from '@rebroid/agent-protocol/testing';
import { readNewestLogs } from '../logs/engine-logs';
import { localEnginePorts } from '../platform/local-engine-ports';
import {
  engineContract,
  fakeEngineGuard,
  type FakeEngine,
  fakeId,
  openFakeEngine,
} from '../testing';
import { startAgentLoopback, until } from '../testing/agent-loopback';
import { engineAgentService } from './agent-service';
import { RemoteEngineHost } from './remote-engine-host';

const hostId = 'h1';
const db = { hostId, id: 'db' };

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** Stands in for the other service of an agent, whose feed says nothing more after its start. */
const libvirtService: AgentService = {
  name: 'libvirt',
  operations: {
    'libvirt.inventory.watch': {
      kind: 'feed',
      feed: (send) => send({ type: 'started' }),
    },
  },
  encodeError: () => ({ type: 'libvirt', message: '' }),
};

const serve = ({ engine }: FakeEngine, log: AgentLog = silentLog) =>
  engineAgentService({
    hostId,
    engine,
    ports: localEnginePorts({ hostId, engine, guard: fakeEngineGuard }),
    log,
  });

/** A fake engine behind an agent, and the host at the other end of the link. */
const openLinkedEngine = async (log?: AgentLog) => {
  const fake = await openFakeEngine();
  fake.on(/^GET \/_ping$/, (_request, response) => response.end('OK'));
  fake.on(/^GET \/events$/, (_request, response) => response.flushHeaders());
  const loopback = await startAgentLoopback(
    hostId,
    [libvirtService, serve(fake, log)],
    log,
  );
  const remote = new RemoteEngineHost(hostId, loopback.agents);
  remote.start();
  const connected = () =>
    until('the engine', () => remote.state().state === 'connected');
  const close = async () => {
    remote.stop();
    await loopback.close();
    fake.close();
  };
  try {
    await connected();
  } catch (error) {
    await close();
    throw error;
  }
  return { fake, loopback, remote, connected, close };
};

engineContract('the ports of an engine behind an agent', async () => {
  const { fake, remote, close } = await openLinkedEngine();
  return {
    ports: remote.ports,
    hostId,
    transport: 'agent',
    state: fake.state,
    close,
  };
});

describe('an engine behind an agent', () => {
  let world: Awaited<ReturnType<typeof openLinkedEngine>>;
  let lines: string[];

  beforeEach(async () => {
    lines = [];
    const write = (message: string, fields?: Record<string, unknown>) => {
      const { err, ...rest } = fields ?? {};
      lines.push(`${message} ${JSON.stringify(rest)} ${String(err ?? '')}`);
    };
    world = await openLinkedEngine({
      debug: write,
      info: write,
      warn: write,
      error: write,
    });
  });

  afterEach(() => world.close());

  it('opens its feed again, while the other service keeps its own', async () => {
    const session = await world.loopback.session();
    const libvirt = { frame: vi.fn(), closed: vi.fn() };
    const end = session.watch('libvirt.inventory.watch', libvirt);
    await until('its first line', () => libvirt.frame.mock.calls.length > 0);
    const states: string[] = [];
    world.remote.subscribe(({ state }) => states.push(state));

    // The agent keeps one reader per feed, so this one ends the host's.
    const other = session.watch('engine.feed', {
      frame: () => undefined,
      closed: () => undefined,
    });
    await until('the end of the feed', () => states.includes('unreachable'));
    await world.connected();
    expect(states).toEqual(['unreachable', 'connected']);
    expect(libvirt.closed).not.toHaveBeenCalled();
    other();
    end();
  });

  it('does not send a removal again when its answer was lost', async () => {
    const { fake, loopback, remote } = world;
    const removals = () =>
      fake.calls.filter((call) => call.startsWith('DELETE /containers/'));
    fake.on(/^DELETE \/containers\//, () => undefined);
    const removal = remote.ports.containers.remove(db, { force: true });
    const failed = expect(removal).rejects.toMatchObject({
      kind: 'connection-lost',
    });
    await until('the removal', () => removals().length > 0);
    loopback.cut();
    await failed;
    await until('the loss', () => remote.state().state !== 'connected');
    loopback.restore();
    await world.connected();
    expect(removals()).toEqual([`DELETE /containers/${fakeId('db')}`]);
  });

  it('is not asked about another host', async () => {
    const session = await world.loopback.session();
    for (const [name, ...args] of [
      ['engine.containers.list', 'h2'],
      ['engine.containers.stop', { ...db, hostId: 'h2' }],
    ] as const)
      await expect(
        session.call(name, args, { deadlineMs: 5_000 }),
      ).rejects.toMatchObject({ kind: 'rejected' });
    expect(world.fake.calls).not.toContain('GET /containers/json');
    expect(world.fake.changes()).toEqual([]);
  });

  it('is not asked with an id that would lead elsewhere', async () => {
    const id = '../../info';
    await expect(
      world.remote.ports.containers.inspect({ hostId, id }),
    ).rejects.toMatchObject({ kind: 'failed' });
    await expect(
      world.remote.ports.containers.openLogs(
        { hostId, id },
        { tail: 1, sinceSeconds: null },
      ),
    ).rejects.toMatchObject({ kind: 'failed' });
    expect(world.fake.calls.some((call) => call.includes('..'))).toBe(false);
  });

  it('sends a log whole, whatever is in it', async () => {
    const text = ','.repeat(200_000);
    world.fake.state.logLines = [text];
    const { stream } = await world.remote.ports.containers.openLogs(db, {
      tail: 1,
      sinceSeconds: null,
    });
    const [entry] = await readNewestLogs(stream, 1024 * 1024);
    expect(entry.text).toBe(text);
  });

  it('writes the names of operations to the log, not what they are about', async () => {
    Object.assign(world.fake.state.container('db').Config, {
      Env: ['PASSWORD=hunter2'],
    });
    const { inspect, remove, stop } = world.remote.ports.containers;
    await inspect(db);
    await expect(remove(db, { force: false })).rejects.toThrow();
    await expect(stop({ hostId, id: 'guarded' })).rejects.toThrow();
    const written = lines.join('\n');
    expect(written).toContain('engine.containers.inspect');
    expect(written).toContain('engine.containers.remove');
    for (const secret of ['hunter2', fakeId('db'), '"db"', 'guarded'])
      expect(written).not.toContain(secret);
  });
});

it('is unsupported behind an agent from before it served engines', async () => {
  const loopback = await startAgentLoopback(hostId, [libvirtService]);
  const remote = new RemoteEngineHost(hostId, loopback.agents);
  remote.start();
  try {
    await until('the agent', () => remote.state().state === 'unsupported');
    expect(remote.state()).toMatchObject({ reason: { code: 'not-served' } });
    await expect(remote.ports.system.info(hostId)).rejects.toMatchObject({
      kind: 'unsupported',
    });
  } finally {
    remote.stop();
    await loopback.close();
  }
});
