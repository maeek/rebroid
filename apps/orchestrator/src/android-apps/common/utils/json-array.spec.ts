import { describe, it, expect } from 'vitest';
import { parseJsonStringArray } from './json-array';

describe('parseJsonStringArray', () => {
  it('parses JSON string arrays defensively', () => {
    expect(
      parseJsonStringArray('["10.0.0.1/32", 123, "192.168.0.0/24"]'),
    ).toEqual(['10.0.0.1/32', '192.168.0.0/24']);
    expect(parseJsonStringArray('{"cidrs":[]}')).toEqual([]);
    expect(parseJsonStringArray('invalid json')).toEqual([]);
  });
});
