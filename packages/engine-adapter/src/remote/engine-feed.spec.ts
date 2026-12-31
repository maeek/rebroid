import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { silentLog } from '@rebroid/agent-protocol/testing';
import { EngineError } from '../contracts/engine-error';
import type { LocalEngine } from '../engine/local-engine';
import { fakeEnginePorts } from '../testing';
import { engineFeed } from './engine-feed';
import type { EngineFrame } from './engine-frames';

const allTopics = ['container', 'image', 'network', 'volume'];

/** An engine whose events and answers a test decides. */
const setup = () => {
  const streams: PassThrough[] = [];
  const ping = vi.fn(async () => 'OK');
  const getEvents = vi.fn(async () => {
    const stream = new PassThrough();
    streams.push(stream);
    return stream;
  });
  const engine = {
    docker: { ping },
    streamDocker: { getEvents },
    read: (operation: () => Promise<unknown>) => operation(),
  } as unknown as LocalEngine;
  const fake = fakeEnginePorts();
  const frames: EngineFrame[] = [];
  const reader = new AbortController();
  return {
    ping,
    getEvents,
    streams,
    ...fake,
    reader,
    open: async () => {
      engineFeed({
        hostId: 'local',
        engine,
        ports: fake.ports,
        log: silentLog,
      })((frame) => frames.push(frame), reader.signal);
      await vi.advanceTimersByTimeAsync(0);
    },
    /** What was told since the last call. */
    told: () => frames.splice(0),
    say: (event: object) => streams.at(-1)?.write(`${JSON.stringify(event)}\n`),
  };
};

describe('the feed of an engine', () => {
  let world: ReturnType<typeof setup>;

  beforeEach(() => {
    vi.useFakeTimers();
    world = setup();
  });

  afterEach(() => {
    world.reader.abort();
  });

  /** Until nothing is left to tell about the start. */
  const settled = async () => {
    await world.open();
    await vi.advanceTimersByTimeAsync(3_000);
    world.told();
  };

  it('starts with the state and then says that every list is new', async () => {
    await world.open();
    expect(world.told()).toEqual([
      {
        type: 'engine',
        state: 'connected',
        info: expect.objectContaining({ name: 'engine-host' }),
      },
    ]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(world.told()).toEqual([{ type: 'changed', topics: allTopics }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.told()).toEqual([]);
  });

  it('tells a burst of changes once, and no rows', async () => {
    await settled();
    for (let count = 0; count < 500; count += 1) {
      world.say({ Type: 'container', Action: 'start', id: `c${count}` });
      world.say({ Type: 'network', Action: 'connect' });
    }
    await vi.advanceTimersByTimeAsync(5_000);
    expect(world.told()).toEqual([
      { type: 'changed', topics: ['container', 'network'] },
    ]);
  });

  it('tells at most one change a second', async () => {
    await settled();
    for (let tenth = 0; tenth < 100; tenth += 1) {
      world.say({ Type: 'image', Action: 'pull' });
      await vi.advanceTimersByTimeAsync(100);
    }
    const count = world.told().length;
    expect(count).toBeGreaterThanOrEqual(9);
    expect(count).toBeLessThanOrEqual(11);
  });

  it('says that everything may have changed when the events are back', async () => {
    await settled();
    world.streams[0].destroy();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(world.getEvents).toHaveBeenCalledTimes(2);
    expect(world.told()).toContainEqual({ type: 'changed', topics: allTopics });
  });

  it('says once that the engine is gone, asks every 5 s, and says that it is back', async () => {
    await settled();
    world.ping.mockRejectedValue(new Error('connect ENOENT /secret/path'));
    world.getEvents.mockRejectedValue(new Error('connect ENOENT'));
    world.streams[0].destroy();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(world.told()).toEqual([
      {
        type: 'engine',
        state: 'unreachable',
        message: 'The container engine is unavailable.',
      },
    ]);
    world.ping.mockClear();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(world.ping.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(world.ping.mock.calls.length).toBeLessThanOrEqual(4);
    expect(world.told()).toEqual([]);

    world.ping.mockResolvedValue('OK');
    await vi.advanceTimersByTimeAsync(6_000);
    expect(world.told()[0]).toMatchObject({ state: 'connected' });
  });

  it('asks again when only the description of the engine fails', async () => {
    world.fail(
      'system.info',
      new EngineError('timeout', 'The engine is slow.'),
    );
    await world.open();
    expect(world.told()).toEqual([
      {
        type: 'engine',
        state: 'unreachable',
        message: 'The engine is slow.',
      },
    ]);
    const asked = world.ping.mock.calls.length;
    await vi.advanceTimersByTimeAsync(12_000);
    expect(world.ping.mock.calls.length).toBeGreaterThan(asked + 1);
  });

  it('stops asking and listening when its reader leaves', async () => {
    await settled();
    world.reader.abort();
    world.ping.mockClear();
    world.streams[0].destroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.ping).not.toHaveBeenCalled();
    expect(world.getEvents).toHaveBeenCalledTimes(1);
    expect(world.told()).toEqual([]);
  });
});
