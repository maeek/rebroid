import { Logger } from '@nestjs/common';
import { StreamRelayError } from '../../stream-relay/contracts/stream-relay.port';
import { alice } from '../testing/workspace-world';
import { openStreamWorld, type StreamWorld } from './testing/stream-world';

const signal = new AbortController().signal;

const pngOf = (width: number, height: number) => {
  const png = Buffer.alloc(24);
  png.write('89504e470d0a1a0a', 'hex');
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png;
};

let w: StreamWorld;
let id: string;
let address: string;

const hold = async () => {
  const { target } = await w.targets.reach(alice, id);
  return w.holds.hold(id, target, signal);
};
/** Streams of a workspace open one after another, with a pause. */
const pause = async () => {
  await jest.advanceTimersByTimeAsync(1_000);
  await w.flush();
};
const holders = () =>
  Object.values(w.relay.writes.at(-1)!.tokens).filter(
    ({ holdsInput }) => holdsInput,
  ).length;

beforeEach(async () => {
  Logger.overrideLogger(false);
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  w = await openStreamWorld();
  id = await w.start();
  address = (await w.workspaces.rows.find(id))!.address;
  w.relay.screens.set(address, pngOf(1920, 1080));
});
afterEach(async () => {
  const closing = w.close();
  await jest.advanceTimersByTimeAsync(200);
  await closing;
  jest.useRealTimers();
});

it('keeps the size of the screen until it is given back, for open and new streams', async () => {
  const early = await w.open(id);
  const { release } = await hold();
  expect(holders()).toBe(1);
  early.browser.receive('r,800x600,primary', false);
  await pause();
  const late = await w.open(id);
  late.browser.receive(
    'SETTINGS,{"initialClientWidth":1280,"initialClientHeight":720}',
    false,
  );
  await w.flush();
  expect(early.workspace.sent).toEqual([]);
  expect(late.workspace.sent).toEqual([
    {
      data: 'SETTINGS,{"initialClientWidth":1920,"initialClientHeight":1080,"manual_resolution":false}',
      isBinary: false,
    },
  ]);

  await release();
  await release();
  await w.flush();
  expect(holders()).toBe(0);
  expect(early.workspace.sent.at(-1)?.data).toBe('r,800x600,primary');
  expect(late.workspace.sent.at(-1)?.data).toBe('r,1280x720,primary');
  early.browser.receive('r,700x500,primary', false);
  await w.flush();
  expect(early.workspace.sent.at(-1)?.data).toBe('r,700x500,primary');
});

it('stays held while a later run has the screen', async () => {
  const { browser, workspace } = await w.open(id);
  const { release: releaseFirst } = await hold();
  const { release: releaseSecond } = await hold();
  await releaseFirst();
  browser.receive('r,800x600,primary', false);
  await w.flush();
  expect(workspace.sent).toEqual([]);
  await releaseSecond();
  await w.flush();
  expect(workspace.sent).toHaveLength(1);
});

it('counts as watched', async () => {
  const before = (await w.workspaces.rows.find(id))!.lastViewedAt!.getTime();
  await pause();
  const { release } = await hold();
  await w.flush();
  const { lastViewedAt } = (await w.workspaces.rows.find(id))!;
  expect(lastViewedAt!.getTime()).toBeGreaterThan(before);
  await release();
});

it('holds nothing when the screen cannot be seen', async () => {
  w.relay.screens.delete(address);
  await expect(hold()).rejects.toBeInstanceOf(StreamRelayError);
  expect(holders()).toBe(0);
  const { browser, workspace } = await w.open(id);
  browser.receive('r,800x600,primary', false);
  await w.flush();
  expect(workspace.sent).toHaveLength(1);
});

it('ends with the workspace, so that people can use it after the next start', async () => {
  const held = await hold();
  expect(held.isOver()).toBe(false);
  await w.workspaces.workspaces.stop(alice, id);
  await w.workspaces.settled(id);
  await w.flush();
  expect(held.isOver()).toBe(true);
  await w.workspaces.workspaces.start(alice, undefined, id);
  await w.workspaces.settled(id);
  await pause();
  const { browser, workspace } = await w.open(id);
  expect(holders()).toBe(0);
  browser.receive('r,800x600,primary', false);
  await w.flush();
  expect(workspace.sent).toHaveLength(1);
});

it('says that a workflow uses the workspace, until the last hold is over', async () => {
  const shown: boolean[] = [];
  w.workspaces.changes.subscribe((change) => {
    if (change.kind === 'changed') shown.push(change.workspace.usedByWorkflow);
  });
  const first = await hold();
  const second = await hold();
  await pause();
  expect(shown.at(-1)).toBe(true);
  await first.release();
  await pause();
  expect(shown.at(-1)).toBe(true);
  await second.release();
  await pause();
  expect(shown.at(-1)).toBe(false);
});
