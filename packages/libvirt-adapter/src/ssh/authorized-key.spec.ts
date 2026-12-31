import { describe, it, expect } from 'vitest';
import { authorizedKeyLine, suggestedSshdConfig } from './authorized-key';

describe('authorizedKeyLine', () => {
  it('refuses an address that could break out of the option', () => {
    expect(() =>
      authorizedKeyLine('ssh-ed25519 AAAA', 'kvm', ['1.2.3.4",command="x']),
    ).toThrow(RangeError);
  });

  it('reduces the host name in the comment to safe characters', () => {
    expect(authorizedKeyLine('k', ' Lab "one"\n#2 ')).toMatch(
      / rebroid-Lab-one-2$/,
    );
  });
});

describe('suggestedSshdConfig', () => {
  it.each(['', ' ', 'a b', 'root\nMatch All', '-x', 'a;b'])(
    'refuses %j as the SSH user instead of printing a broken block',
    (username) => {
      expect(() => suggestedSshdConfig(username)).toThrow(RangeError);
    },
  );
});
