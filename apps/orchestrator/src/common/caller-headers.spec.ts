import { it, expect } from 'vitest';
import { readCaller } from './caller-headers';

const names = { user: 'x-user', scope: 'x-scope' };

it.each([
  [undefined, 'owner'],
  ['owner', 'owner'],
  ['all', 'all'],
])('reads the scope %s as %s', (scope, expected) => {
  expect(readCaller({ 'x-user': 'ada', 'x-scope': scope }, names)).toEqual({
    userId: 'ada',
    scope: expected,
  });
});

it.each([undefined, '', ['ada', 'eve'], 'a'.repeat(201)])(
  'refuses the user %j, also when the scope is wrong too',
  (user) => {
    expect(() =>
      readCaller({ 'x-user': user, 'x-scope': 'other' }, names),
    ).toThrow('The x-user header is required.');
  },
);

it.each(['', 'ALL', 'admin', ['all']])('refuses the scope %j', (scope) => {
  expect(() =>
    readCaller({ 'x-user': 'ada', 'x-scope': scope }, names),
  ).toThrow('The x-scope header must be "all" or "owner".');
});
