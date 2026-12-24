import {
  EngineError,
  isEngineUnavailable,
  markEngineUnavailable,
  type EngineErrorKind,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  engineRejection,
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
