import { describe, it, expect } from 'vitest';
import {
  externalDeviceActor,
  externalDeviceUser,
} from './external-device-actor';

describe('external device actor headers', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['repeated', ['user-1', 'user-2']],
    ['too long', 'u'.repeat(201)],
  ])('requires an account when the user header is %s', (_label, user) => {
    expect(() =>
      externalDeviceActor({
        'x-rebroid-device-user': user,
        'x-rebroid-device-admin': 'true',
      }),
    ).toThrow('External device account required.');
    expect(() => externalDeviceUser(user as string, 'true')).toThrow(
      'External device owner required.',
    );
  });
});
