import { describe, it, expect } from 'vitest';
import { AgentLinkError } from '@rebroid/agent-protocol';
import {
  EngineError,
  isEngineUnavailable,
  markEngineUnavailable,
  type EngineErrorKind,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  engineRejection,
  explainedChange,
  fromLocalEngine,
  localEngineFailure,
} from './engine-errors';

it.each([
  ['not-found', 'not_found'],
  ['conflict', 'conflict'],
  ['refused', 'conflict'],
  ['too-large', 'too_large'],
  ['unavailable', 'unavailable'],
  ['unsupported', 'unavailable'],
  ['timeout', 'unavailable'],
  ['connection-lost', 'unavailable'],
  ['failed', 'unavailable'],
] as const)('answers %s with %s and the same text', (kind, rejection) => {
  const answer = engineRejection(new EngineError(kind, 'What happened.'));
  expect(answer).toBeInstanceOf(RequestRejectedError);
  expect(answer).toMatchObject({ rejection, message: 'What happened.' });
  expect(isEngineUnavailable(answer)).toBe(kind === 'unavailable');
  expect(answer.code).toBe(
    kind === 'unavailable' ? 'container_engine_unavailable' : undefined,
  );
});

describe(localEngineFailure.name, () => {
  const cause = Object.assign(new Error('from the engine'), {
    statusCode: 500,
  });
  const failure = (kind: EngineErrorKind) =>
    localEngineFailure(new EngineError(kind, undefined, { cause }));

  it('explains what the ports know', () => {
    for (const kind of ['not-found', 'conflict', 'refused', 'too-large'])
      expect(failure(kind as EngineErrorKind)).toBeInstanceOf(
        RequestRejectedError,
      );
  });

  it('keeps the error of the engine for everything else', () => {
    for (const kind of ['failed', 'timeout', 'connection-lost', 'unavailable'])
      expect(failure(kind as EngineErrorKind)).toBe(cause);
  });

  it('leaves other errors alone', () => {
    expect(localEngineFailure(cause)).toBe(cause);
  });
});

it('keeps the mark of an engine that cannot be reached', async () => {
  const cause = new Error('connect ENOENT');
  markEngineUnavailable(cause);
  const failed = fromLocalEngine(
    Promise.reject(new EngineError('unavailable', undefined, { cause })),
  );
  await expect(failed).rejects.toBe(cause);
  expect(isEngineUnavailable(cause)).toBe(true);
});

describe(explainedChange.name, () => {
  const missing = new AgentLinkError('unsupported');

  it.each([
    ['a refusal', new EngineError('refused', 'Why.'), 'docker_change_failed'],
    ['a conflict', new EngineError('conflict', 'Why.'), 'docker_change_failed'],
    [
      'an answer that was lost',
      new EngineError('connection-lost', 'It may have run.'),
      'docker_change_failed',
    ],
    [
      'an operation the agent does not know',
      new EngineError('unsupported', undefined, { cause: missing }),
      'agent_outdated',
    ],
    [
      'a host without an engine',
      new EngineError('unsupported', 'It serves no engine.'),
      'docker_change_failed',
    ],
    [
      'an engine that is down',
      new EngineError('unavailable'),
      'container_engine_unavailable',
    ],
    ['a missing container', new EngineError('not-found'), undefined],
  ])('lets the console explain %s', async (_, failure, code) => {
    const rejected = engineRejection(failure);
    const error: unknown = await explainedChange(
      Promise.reject(rejected),
    ).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      rejection: rejected.rejection,
      message: failure.message,
      cause: failure,
    });
    expect((error as RequestRejectedError).code).toBe(code);
    expect(isEngineUnavailable(error)).toBe(failure.kind === 'unavailable');
  });

  it('leaves answers and other errors alone', async () => {
    await expect(explainedChange(Promise.resolve(1))).resolves.toBe(1);
    const other = new Error('other');
    await expect(explainedChange(Promise.reject(other))).rejects.toBe(other);
  });
});
