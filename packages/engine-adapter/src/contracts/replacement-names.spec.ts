import { describe, it, expect } from 'vitest';
import { replacementNames, unfinishedReplacements } from './replacement-names';

const mark = '0a1b2c3d';

describe('what a replacement leaves', () => {
  it('is known by its names, together with the container it is about', () => {
    const { created, old } = replacementNames('db', mark);
    expect(
      unfinishedReplacements([
        'db',
        created,
        old,
        'web',
        'day-before-tomorrow',
      ]),
    ).toEqual(new Set(['db', created, old]));
  });

  it('is known when the name was too long to keep whole', () => {
    const name = 'a'.repeat(120);
    const { old } = replacementNames(name, mark);
    expect(unfinishedReplacements([name, old, 'b'])).toEqual(
      new Set([name, old]),
    );
  });

  it('is nothing where no replacement was', () => {
    expect(unfinishedReplacements(['db', 'db-before-1']).size).toBe(0);
  });
});
