import { describe, it, expect, vi } from 'vitest';
import { XmlParseError } from '../xml/xml-document';
import { xmlReader } from './read-calls';

describe('xmlReader', () => {
  it('fails safely for XML it cannot read and logs none of it', () => {
    const warn = vi.fn();
    const parsed = xmlReader(
      { debug: vi.fn(), warn, error: vi.fn() },
      'Unreadable.',
    );

    expect(() =>
      parsed(() => {
        throw new XmlParseError('/secret/path');
      }),
    ).toThrow(expect.objectContaining({ kind: 'Failed' }));
    expect(warn).toHaveBeenCalledWith('Unreadable.');
    expect(() =>
      parsed(() => {
        throw new TypeError('bug');
      }),
    ).toThrow(TypeError);
  });
});
