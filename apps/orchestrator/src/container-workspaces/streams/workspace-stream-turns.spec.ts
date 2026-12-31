import { it, expect, beforeEach, vi } from 'vitest';
import { WorkspaceStreamTurns } from './workspace-stream-turns';

const never = new AbortController().signal;

beforeEach(() => vi.useFakeTimers());

it('lets the streams of one workspace open one after the other, in their order', async () => {
  const turns = new WorkspaceStreamTurns();
  const opened: string[] = [];
  const open = (workspaceId: string, name: string) =>
    turns.take(workspaceId, never).then(() => opened.push(name));
  void open('a', 'first');
  void open('a', 'second');
  void open('a', 'third');
  void open('b', 'other');
  await vi.advanceTimersByTimeAsync(0);
  expect(opened).toEqual(['first', 'other']);
  await vi.advanceTimersByTimeAsync(700);
  expect(opened).toEqual(['first', 'other', 'second']);
  await vi.advanceTimersByTimeAsync(700);
  expect(opened).toEqual(['first', 'other', 'second', 'third']);

  await vi.advanceTimersByTimeAsync(700);
  await open('a', 'later');
  expect(opened.at(-1)).toBe('later');
});

it('stops waiting when the stream is given up', async () => {
  const turns = new WorkspaceStreamTurns();
  const given = new AbortController();
  await turns.take('a', never);
  const waiting = expect(turns.take('a', given.signal)).rejects.toBe('closed');
  given.abort('closed');
  await waiting;
  expect(vi.getTimerCount()).toBe(0);
});
