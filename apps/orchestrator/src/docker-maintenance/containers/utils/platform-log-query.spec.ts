import { describe, it, expect } from 'vitest';
import {
  parsePlatformLogTail,
  parsePlatformLogWindow,
} from './platform-log-query';

describe('platform log query', () => {
  it('keeps the default for an absent tail and accepts positive whole numbers', () => {
    expect(parsePlatformLogTail(undefined)).toBeUndefined();
    expect(parsePlatformLogTail('')).toBeUndefined();
    expect(parsePlatformLogTail('2000')).toBe(2000);
  });

  it.each(['NaN', '0', '-1', '1.5'])('rejects the tail %s', (tail) => {
    expect(() => parsePlatformLogTail(tail)).toThrow(
      expect.objectContaining({
        status: 400,
        message: 'The log tail must be a positive whole number.',
      }),
    );
  });

  it('accepts a window of up to 30 days', () => {
    expect(parsePlatformLogWindow(undefined)).toBeUndefined();
    expect(parsePlatformLogWindow('3600')).toBe(3600);
    expect(parsePlatformLogWindow(String(30 * 24 * 60 * 60))).toBe(2_592_000);
  });

  it.each(['0', '2592001', 'abc'])('rejects the window %s', (window) => {
    expect(() => parsePlatformLogWindow(window)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });
});
