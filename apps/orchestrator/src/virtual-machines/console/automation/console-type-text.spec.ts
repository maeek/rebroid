import { describe, it, expect } from 'vitest';
import { planTyping } from './console-type-text';

const typed = (...of: Parameters<typeof planTyping>) =>
  planTyping(...of)
    .events.map((event) => `${event.down ? '+' : '-'}${event.code}`)
    .join(' ');

describe('typing plan', () => {
  it('types what the layout has keys for, with Shift held around its key', () => {
    expect(typed('aB', 'us')).toBe(
      '+KeyA -KeyA +ShiftLeft +KeyB -KeyB -ShiftLeft',
    );
    expect(planTyping('aB', 'us').untypable).toEqual([]);
  });

  it('holds AltGr for the characters that need it', () => {
    expect(typed('@', 'de')).toBe('+AltRight +KeyQ -KeyQ -AltRight');
  });
});
