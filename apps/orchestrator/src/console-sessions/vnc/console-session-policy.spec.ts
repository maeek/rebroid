import { describe, it, expect } from 'vitest';
import {
  capabilitiesOfPolicy,
  consolePolicyOf,
  isWithin,
} from './console-session-policy';

describe('console session policy', () => {
  it.each([
    [{ control: false, clipboard: false }],
    [{ control: true, clipboard: false }],
    [{ control: false, clipboard: true }],
    [{ control: true, clipboard: true }],
  ])('gives a console exactly what was granted: %j', (granted) => {
    const policy = consolePolicyOf(granted);

    expect(policy).toEqual({
      ...granted,
      resizeLocked: false,
      clipboardLocked: false,
    });
    expect(capabilitiesOfPolicy(policy)).toEqual(granted);
  });

  it('tells whether what is wanted is within what is held', () => {
    const none = { control: false, clipboard: false };
    const control = { control: true, clipboard: false };
    const both = { control: true, clipboard: true };

    expect(isWithin(none, none)).toBe(true);
    expect(isWithin(control, both)).toBe(true);
    expect(isWithin(both, control)).toBe(false);
    expect(isWithin(control, none)).toBe(false);
    expect(isWithin(none, { control: false, clipboard: true })).toBe(true);
  });
});
