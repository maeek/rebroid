import { it, expect } from 'vitest';
import { readCaller } from './caller-headers';

const names = { user: 'x-user', scope: 'x-scope' };

it.each([undefined, '', ['ada', 'eve'], 'a'.repeat(201)])(
  'refuses the user %j, also when the scope is wrong too',
  (user) => {
    expect(() =>
      readCaller({ 'x-user': user, 'x-scope': 'other' }, names),
    ).toThrow('The x-user header is required.');
  },
);
