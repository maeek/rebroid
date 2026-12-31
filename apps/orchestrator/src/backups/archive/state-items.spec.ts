import { describe, it, expect } from 'vitest';
import { stagedEntryPath, stagedPath, stateItems } from './state-items';

describe('backup state items', () => {
  it('keeps the names released archives and pre-restore folders use', () => {
    expect(stateItems.map(({ name }) => name)).toEqual([
      'web/web.sqlite',
      'web/device-icons',
      'web/mfa-encryption-key',
      'orchestrator/orchestrator.sqlite',
      'orchestrator/orchestrator-settings.json',
      'orchestrator/runtime-snapshots',
      'secrets/workflow-input-keys',
      'secrets/external-adb-keys',
    ]);
  });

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

  it('puts a file of a staged directory below it', () => {
    const keys = stateItems[7];
    expect(stagedPath(keys)).toBe('staged/secrets/external-adb-keys');
    expect(stagedPath(keys, 'adbkey')).toBe(
      'staged/secrets/external-adb-keys/adbkey',
    );
  });
});
