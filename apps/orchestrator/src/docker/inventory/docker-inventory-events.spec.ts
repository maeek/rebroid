import { PassThrough } from 'node:stream';
import { DockerInventoryEvents } from './docker-inventory-events';

const flush = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

function setup() {
  const streams: PassThrough[] = [];
  const open = jest.fn((signal: AbortSignal) => {
    const stream = new PassThrough();
    signal.addEventListener('abort', () => stream.destroy(), { once: true });
    streams.push(stream);
    return Promise.resolve(stream);
  });
  const logger = { log: jest.fn(), warn: jest.fn() };
  const events = new DockerInventoryEvents(open, logger);
  const send = (event: object) =>
    streams.at(-1)?.write(`${JSON.stringify(event)}\n`);
  return { events, open, streams, logger, send };
}

describe(DockerInventoryEvents.name, () => {
  afterEach(() => jest.useRealTimers());

  it('reports no version until subscribed and changes it only for relevant events', async () => {
    const { events, send } = setup();
    expect(events.version(['container'])).toBeNull();
    events.start();
    await flush();

    const containers = events.version(['container']);
    const networks = events.version(['network']);
    expect(containers).not.toBeNull();

    send({ Type: 'container', Action: 'exec_start: sh -c true' });
    send({ Type: 'container', Action: 'resize' });
    await flush();
    expect(events.version(['container'])).toBe(containers);

    send({ Type: 'container', Action: 'start' });
    await flush();
    expect(events.version(['container'])).not.toBe(containers);
    expect(events.version(['network'])).toBe(networks);
    events.stop();
  });

  it('reassembles events split across chunks and treats an unreadable event as any change', async () => {
    const { events, streams } = setup();
    events.start();
    await flush();
    const before = events.version(['image', 'network']);

    const text = `${JSON.stringify({ Type: 'image', Action: 'pull' })}\n`;
    streams[0].write(text.slice(0, 7));
    await flush();
    expect(events.version(['image'])).toBe(
      before?.split(':').slice(0, 2).join(':'),
    );
    streams[0].write(text.slice(7));
    await flush();
    const afterImage = events.version(['network']);
    expect(events.version(['image', 'network'])).not.toBe(before);

    streams[0].write('{not json\n');
    await flush();
    expect(events.version(['network'])).not.toBe(afterImage);
    events.stop();
  });

  it('starts a new epoch on reconnect and backs off while Docker refuses the stream', async () => {
    jest.useFakeTimers();
    const { events, open, streams, logger } = setup();
    events.start();
    await flush();
    const first = events.version(['container']);

    streams[0].end();
    await jest.advanceTimersByTimeAsync(0);
    expect(events.version(['container'])).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);

    open.mockRejectedValueOnce(new Error('connect ENOENT'));
    await jest.advanceTimersByTimeAsync(1_000);
    expect(open).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1_999);
    expect(open).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(3);

    const resumed = events.version(['container']);
    expect(resumed).not.toBeNull();
    expect(resumed).not.toBe(first);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledTimes(1);

    events.stop();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(open).toHaveBeenCalledTimes(3);
    expect(events.version(['container'])).toBeNull();
  });

  it('keeps the new stream when the stopped one ends late', async () => {
    jest.useFakeTimers();
    const { events, open } = setup();
    const late = new PassThrough();
    open.mockResolvedValueOnce(late);
    events.start();
    await flush();
    const before = events.version(['container']);

    events.stop();
    events.start();
    await flush();
    const after = events.version(['container']);
    expect(after).not.toBeNull();
    expect(after).not.toBe(before);

    late.end();
    late.resume();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(late.destroyed).toBe(true);
    expect(events.version(['container'])).toBe(after);
    expect(open).toHaveBeenCalledTimes(2);
    events.stop();
  });
});
