import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { admin, alice, bob } from '../testing/workspace-world';
import {
  accountSessionId,
  openStreamWorld,
  type StreamWorld,
} from './testing/stream-world';
import type { StreamUpload } from './workspace-stream-uploads';

const refused = { code: 4001, reason: 'Invalid Token' };

const failure = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const body = error.getResponse() as { code: string };
    return { status: error.getStatus(), code: body.code };
  }
  throw new Error('It did not fail.');
};

let w: StreamWorld;
let logged: string[];

const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 1_000) {
    await vi.advanceTimersByTimeAsync(Math.min(left, 1_000));
    await w.flush(2);
  }
};

beforeEach(async () => {
  logged = [];
  const keep = (...lines: unknown[]) => logged.push(JSON.stringify(lines));
  Logger.overrideLogger({ log: keep, warn: keep, error: keep, debug: keep });
  vi.useFakeTimers();
  w = await openStreamWorld();
});

afterEach(async () => {
  const closing = w.close();
  await vi.advanceTimersByTimeAsync(200);
  await closing;
  vi.useRealTimers();
  Logger.overrideLogger(false);
});

describe('taking a ticket', () => {
  it('is refused unless the workspace runs', async () => {
    const id = await w.start();
    await w.workspaces.workspaces.stop(alice, id);
    const notRunning = { status: 409, code: 'workspace_not_running' };
    expect(await failure(w.mint(id))).toEqual(notRunning);
    await w.workspaces.settled(id);
    expect(await failure(w.mint(id))).toEqual(notRunning);
  });

  it('is refused for a container that stopped or was replaced behind Rebroid', async () => {
    const id = await w.start();
    const { container } = w.workspaces.containers.of(id);
    container!.running = false;
    expect(await failure(w.mint(id))).toMatchObject({ status: 409 });
    container!.running = true;
    container!.id = 'another';
    expect(await failure(w.mint(id))).toMatchObject({ status: 409 });
  });

  it('is refused without a stream relay', async () => {
    const id = await w.start();
    w.relay.installed = false;
    expect(await failure(w.mint(id))).toEqual({
      status: 409,
      code: 'workspace_relay_unavailable',
    });
  });
});

describe('opening a stream', () => {
  it('uses a ticket up also when it is refused', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    await w.connect(id, ticket, 'https://evil.example').served;
    const { browser, served } = w.connect(id, ticket);
    await served;
    expect(browser.closedWith).toEqual(refused);
    expect(w.relay.writes).toEqual([]);
  });

  it('finds a new run by itself when nothing told of it', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const { container } = w.workspaces.containers.of(id);
    const state = await w.workspaces.containers.inspect({
      kind: 'container-workspace',
      id,
    });
    vi.spyOn(w.workspaces.containers, 'inspect').mockResolvedValue({
      ...state!,
      containerId: container!.id,
      startedAt: '2026-12-24T10:00:00Z',
    });
    const { browser, served } = w.connect(id, ticket);
    await served;
    expect(browser.closedWith).toEqual(refused);
    expect(w.relay.writes).toEqual([]);
  });
});

describe('the tokens of a workspace', () => {
  it('are not sent to a container that is gone', async () => {
    const id = await w.start();
    const { served } = await w.open(id);
    const written = w.relay.writes.length;
    await w.workspaces.workspaces.stop(alice, id);
    await served;
    await w.workspaces.settled(id);
    expect(w.relay.writes).toHaveLength(written);
  });
});

describe('what ends a stream', () => {
  it('leaves the streams of others alone when an account is revoked', async () => {
    const [mine, theirs] = [await w.start(), await w.start(bob)];
    const kept = await w.open(theirs, { caller: bob });
    await w.open(mine);
    await w.mint(mine);
    expect(w.streams.revokeForUsers(['alice'])).toBe(2);
    await w.flush();
    expect(kept.browser.closedWith).toBeNull();
  });

  it('is that web is silent for a minute', async () => {
    const { browser, end } = await w.open(await w.start());
    w.web.isDown = true;
    await advance(55_000);
    expect(browser.closedWith).toBeNull();
    await advance(6_000);
    expect(browser.closedWith).toEqual(refused);
    expect(end.reason).toBe('unverified');
  });

  it('is that the ticket was not used within a minute', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const ends: string[] = [];
    w.streams.onEnd({ ticket, workspaceId: id }, (reason) => ends.push(reason));
    await advance(59_000);
    expect(ends).toEqual([]);
    await advance(1_000);
    expect(ends).toEqual(['expired']);
  });
});

describe('following a stream', () => {
  it('takes four listeners at once, and forgets one that stops', async () => {
    const id = await w.start();
    const { ticket } = await w.mint(id);
    const listener = vi.fn();
    const follow = () => w.streams.onEnd({ ticket, workspaceId: id }, listener);
    const stops = [follow(), follow(), follow(), follow()];
    expect(follow()).toBeNull();
    stops[0]!();
    stops[0]!();
    expect(follow()).not.toBeNull();
    expect(follow()).toBeNull();
    w.streams.revokeForUsers(['alice']);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe('uploading', () => {
  const file = (
    content: Buffer | string = 'hello',
    changed: Partial<StreamUpload> = {},
  ): StreamUpload => ({
    path: 'Desktop/report%20one.txt',
    bytes: undefined,
    body: Readable.from([Buffer.from(content as string)]),
    signal: new AbortController().signal,
    ...changed,
  });

  it('needs an open stream', async () => {
    const id = await w.start();
    const gone = { status: 401, code: 'unauthenticated' };
    const { ticket } = await w.mint(id);
    const request = { ticket, workspaceId: id };
    expect(await failure(w.streams.upload(request, file()))).toEqual(gone);
    const { browser, served } = w.connect(id, ticket);
    await w.flush();
    await w.streams.upload(request, file());
    browser.terminate();
    await served;
    expect(await failure(w.streams.upload(request, file()))).toEqual(gone);
    expect(w.relay.uploads).toHaveLength(1);
  });

  it('needs control', async () => {
    const id = await w.start();
    const { ticket } = await w.open(id, { control: false });
    expect(
      await failure(w.streams.upload({ ticket, workspaceId: id }, file())),
    ).toEqual({ status: 403, code: 'forbidden' });
    expect(w.relay.uploads).toEqual([]);
  });

  it('is refused where the template takes no files, whatever the rights', async () => {
    const id = await w.start(admin, { settings: { uploads: false } });
    const { ticket } = await w.open(id, { caller: admin });
    // An edit counts from the next start.
    await w.workspaces.db.query('UPDATE container_workspaces SET uploads = 1');
    expect(
      await failure(w.streams.upload({ ticket, workspaceId: id }, file())),
    ).toEqual({ status: 403, code: 'forbidden' });
    expect(w.relay.uploads).toEqual([]);
  });

  it('refuses more than 64 MiB, also when the request does not say so', async () => {
    const id = await w.start();
    const { ticket } = await w.open(id);
    const request = { ticket, workspaceId: id };
    const tooLarge = { status: 413, code: 'payload_too_large' };
    const limit = 64 * 1024 ** 2;
    expect(
      await failure(w.streams.upload(request, file('', { bytes: limit + 1 }))),
    ).toEqual(tooLarge);
    const chunk = Buffer.alloc(16 * 1024 ** 2);
    const body = Readable.from([chunk, chunk, chunk, chunk, Buffer.from('x')]);
    expect(
      await failure(w.streams.upload(request, file('', { body }))),
    ).toEqual(tooLarge);
    expect(w.relay.uploads).toEqual([]);
  });

  it('takes four files at once and ends them with the stream', async () => {
    const id = await w.start();
    const { ticket, browser } = await w.open(id);
    w.relay.beforeUpload = () => new Promise(() => undefined);
    const send = () =>
      failure(w.streams.upload({ ticket, workspaceId: id }, file()));
    const running = [send(), send(), send(), send()];
    expect(await send()).toEqual({ status: 429, code: 'rate_limited' });
    browser.terminate();
    for (const { status } of await Promise.all(running))
      expect(status).toBe(401);
  });
});

it('writes no name, ticket, token or content to the log', async () => {
  const id = await w.start();
  const { ticket, token, browser, workspace, served } = await w.open(id);
  browser.receive('typed text', false);
  workspace.receive('shown text', false);
  w.relay.beforeWrite = () => {
    throw new Error('The relay is away.');
  };
  browser.terminate();
  await served;

  const log = logged.join('\n');
  expect(log).toContain('container-workspace.stream.open');
  expect(log).toContain('container-workspace.stream.close');
  for (const secret of [
    ticket,
    createHash('sha256').update(ticket).digest('hex'),
    token,
    accountSessionId,
    'typed text',
    'shown text',
    'Work"',
  ])
    expect(log).not.toContain(secret);
});
