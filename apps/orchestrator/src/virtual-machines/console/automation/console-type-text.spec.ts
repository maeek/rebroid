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

  it('types a dead-key character as the dead key and then its base key', () => {
    expect(typed('ê', 'fr')).toBe('+BracketLeft -BracketLeft +KeyE -KeyE');
  });

  it('names each character without a key once, in order of first appearance', () => {
    expect(planTyping('a€ä€éb', 'us').untypable).toEqual(['€', 'ä', 'é']);
  });

  it('plans nothing for an empty text', () => {
    expect(planTyping('', 'us')).toEqual({ events: [], untypable: [] });
  });
});
