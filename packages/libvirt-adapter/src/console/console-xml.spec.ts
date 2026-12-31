import { describe, it, expect } from 'vitest';
import { readConsoleXml } from './console-xml';

describe('readConsoleXml', () => {
  it('reads a machine without devices as having nothing', () => {
    expect(readConsoleXml('<domain/>')).toEqual({
      vnc: null,
      tablet: false,
      sound: false,
      vdagent: null,
      spiceAgentChannel: false,
    });
  });
});
