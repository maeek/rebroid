import { it, expect, beforeEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import { MetricsService } from '../../metrics/metrics.service';
import { FakeStreamRelay } from './testing/fake-stream-relay';
import { WorkspaceStreamMetrics } from './workspace-stream-metrics';
import { WorkspaceStreamTokens } from './workspace-stream-tokens';

const target = { address: '10.213.0.2', masterToken: 'master' };
const control = { control: true };
const signal = new AbortController().signal;

let relay: FakeStreamRelay;
let tokens: WorkspaceStreamTokens;

beforeAll(() => Logger.overrideLogger(false));
beforeEach(() => {
  relay = new FakeStreamRelay();
  tokens = new WorkspaceStreamTokens(
    relay,
    new WorkspaceStreamMetrics(new MetricsService()),
  );
});

const written = () => relay.writes.map((write) => Object.keys(write.tokens));

it('writes the whole table each time, one write after another', async () => {
  let running = 0;
  relay.beforeWrite = async () => {
    running += 1;
    expect(running).toBe(1);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
  };
  await Promise.all([
    tokens.admit('w', target, 'a', control, signal),
    tokens.admit('w', target, 'b', { control: false }, signal),
  ]);
  await tokens.withdraw('w', 'a', false);

  expect(written()).toEqual([['a'], ['a', 'b'], ['b']]);
  expect(relay.writes[1]).toEqual({
    target,
    tokens: { a: { role: 'controller' }, b: { role: 'viewer' } },
  });
});

it('keeps the tables of workspaces apart', async () => {
  await tokens.admit('w', target, 'a', control, signal);
  await tokens.admit('x', target, 'b', control, signal);
  expect(written()).toEqual([['a'], ['b']]);
});

it('takes a token back that was given up while it was written', async () => {
  let finish = () => undefined as void;
  relay.beforeWrite = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  const leaving = new AbortController();
  const admitted = tokens.admit('w', target, 'a', control, leaving.signal);
  await new Promise((resolve) => setImmediate(resolve));
  leaving.abort(new Error('closed'));
  await expect(admitted).rejects.toThrow('closed');

  relay.beforeWrite = () => undefined;
  finish();
  await tokens.withdraw('w', 'a', false);
  expect(written().at(-1)).toEqual([]);
});

it('writes nothing for a token that never went out', async () => {
  const left = AbortSignal.abort(new Error('closed'));
  await expect(tokens.admit('w', target, 'a', control, left)).rejects.toThrow(
    'closed',
  );
  await tokens.withdraw('w', 'a', false);
  expect(relay.writes).toEqual([]);
});

it('holds the input next to the streams until it is given up', async () => {
  await tokens.holdInput('w', target, 'run', signal);
  await tokens.admit('w', target, 'a', control, signal);
  expect(relay.writes[1].tokens).toEqual({
    run: { role: 'controller', holdsInput: true },
    a: { role: 'controller' },
  });
  await tokens.withdraw('w', 'run', false);
  expect(written().at(-1)).toEqual(['a']);
});
