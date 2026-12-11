import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { ProviderRequestAbort } from '../../ai-provider/ai-provider-http';
import { OperationDeadlineExceededError } from '../operation-deadline';
import { errorBody } from './error-body';
import {
  genericFailureMessage,
  publicFailure,
  publicFailureMessage,
} from './public-failure-message';

class DomainFailure extends Error {}
class LibraryFailure extends Error {}

describe('publicFailure', () => {
  it.each([
    ['an upstream response object', { message: 'upstream said: key sk-123' }],
    ['an upstream body', { body: '{"error":{"message":"quota for org-9"}}' }],
    ['a thrown string', 'raw upstream text'],
    ['a library error subclass', new LibraryFailure('driver detail')],
    ['a TypeError', new TypeError('fetch failed')],
    [
      'an Error with upstream fields',
      Object.assign(new Error('(HTTP code 500) server error - disk'), {
        statusCode: 500,
        json: { message: 'disk' },
      }),
    ],
    [
      'a system error',
      Object.assign(new Error('ENOENT: /secret/path'), { code: 'ENOENT' }),
    ],
    [
      'an HttpException with an unregistered code',
      new BadGatewayException({ code: 'provider_said', message: 'raw body' }),
    ],
  ])('replaces %s with a generic message', (_label, error) => {
    const failure = publicFailure(error);

    expect(failure.redacted).toBe(true);
    expect(failure.message).not.toMatch(
      /upstream|sk-123|org-9|driver|disk|secret|raw/,
    );
  });

  it('uses the generic message for unknown failures', () => {
    expect(publicFailureMessage({ reason: 'upstream' })).toBe(
      genericFailureMessage,
    );
  });

  it.each([
    [
      'an errorBody() exception',
      new ConflictException(errorBody('application_busy', 'The app is busy.')),
      'The app is busy.',
    ],
    [
      'an uncoded HttpException',
      new BadRequestException(
        'Raw AI shell access requires an interactive run.',
      ),
      'Raw AI shell access requires an interactive run.',
    ],
    [
      'validation messages',
      new BadRequestException(['a is required', 'b is required']),
      'a is required; b is required',
    ],
    [
      'a plain Error',
      new Error('Package com.example is not installed.'),
      'Package com.example is not installed.',
    ],
    [
      'a plain Error with a cause',
      new Error('Android UI hierarchy is unavailable.', {
        cause: { body: 'adb detail' },
      }),
      'Android UI hierarchy is unavailable.',
    ],
    [
      'a common timeout',
      new OperationDeadlineExceededError(),
      'Operation deadline exceeded.',
    ],
    [
      'a provider cancellation',
      new ProviderRequestAbort('canceled'),
      'Provider request was canceled.',
    ],
    [
      'an abort signal reason',
      new DOMException('This operation was aborted', 'AbortError'),
      'The operation was canceled.',
    ],
  ])('keeps the message of %s', (_label, error, message) => {
    expect(publicFailure(error)).toEqual({ message, redacted: false });
  });

  it('keeps the message of a listed domain error class', () => {
    const error = new DomainFailure('Target device is offline.');

    expect(publicFailure(error).redacted).toBe(true);
    expect(publicFailure(error, [DomainFailure])).toEqual({
      message: 'Target device is offline.',
      redacted: false,
    });
  });
});
