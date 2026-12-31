import { describe, it, expect } from 'vitest';
import { stagedEntryPath } from './state-items';

describe('backup state items', () => {
  it('stages the databases and files, and leaves the rest in the archive', () => {
    expect(stagedEntryPath('web/web.sqlite')).toBe('staged/web/web.sqlite');
    expect(stagedEntryPath('orchestrator/runtime-snapshots/a/b.jpg')).toBe(
      'staged/orchestrator/runtime-snapshots/a/b.jpg',
    );
    for (const entry of [
      'apks/a.apk',
      'volumes/0.tar.zst',
      'secrets.sealed',
      'web/device-icons',
      'web/web.sqlite/x',
      'web/mfa-encryption-key',
      'secrets/external-adb-keys/adbkey',
    ])
      expect(stagedEntryPath(entry)).toBeNull();
  });
});
