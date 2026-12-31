import { describe, it, expect } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { normalizeDataPath, normalizeEntryName } from './runtime-file-path';

describe('runtime file paths', () => {
  it.each([
    '/data/../../etc/passwd',
    '/etc/passwd',
    'data/media/0',
    '/data/file\0name',
  ])('rejects a path that can escape /data: %s', (path) => {
    expect(() => normalizeDataPath(path)).toThrow(ConflictException);
  });

  it.each(['', '.', '..', 'nested/name', 'nested\\name', 'line\nbreak'])(
    'rejects an unsafe entry name: %s',
    (name) => {
      expect(() => normalizeEntryName(name)).toThrow(ConflictException);
    },
  );
});
