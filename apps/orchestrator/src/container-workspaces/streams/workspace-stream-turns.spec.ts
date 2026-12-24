import { WorkspaceStreamTurns } from './workspace-stream-turns';

const never = new AbortController().signal;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('lets the streams of one workspace open one after the other, in their order', async () => {
  const turns = new WorkspaceStreamTurns();
  const opened: string[] = [];
  const open = (workspaceId: string, name: string) =>
    turns.take(workspaceId, never).then(() => opened.push(name));
  void open('a', 'first');
  void open('a', 'second');
  void open('a', 'third');
  void open('b', 'other');
  await jest.advanceTimersByTimeAsync(0);
  expect(opened).toEqual(['first', 'other']);
  await jest.advanceTimersByTimeAsync(700);
  expect(opened).toEqual(['first', 'other', 'second']);
  await jest.advanceTimersByTimeAsync(700);
  expect(opened).toEqual(['first', 'other', 'second', 'third']);

  await jest.advanceTimersByTimeAsync(700);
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
  expect(jest.getTimerCount()).toBe(0);
});
