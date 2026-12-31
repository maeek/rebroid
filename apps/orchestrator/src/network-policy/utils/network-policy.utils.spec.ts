import { describe, it, expect } from 'vitest';
import { extractHostname, uniqueStrings } from './network-policy.utils';

describe('network policy utils', () => {
  it('extracts hostnames and normalizes network metadata helpers', () => {
    expect(extractHostname('https://example.com:3000/api')).toBe('example.com');
    expect(extractHostname('example.internal:8080')).toBe('example.internal');
    expect(extractHostname('')).toBeNull();
    expect(uniqueStrings(['a', 'b', 'a'])).toEqual(['a', 'b']);
  });
});
