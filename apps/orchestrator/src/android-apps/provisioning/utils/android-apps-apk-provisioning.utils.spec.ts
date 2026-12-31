import { describe, it, expect } from 'vitest';
import { shellQuote } from '../../../common/shell-quote';
import { spawnSync } from 'node:child_process';
import {
  buildPmInstallCommand,
  resolveInstalledPackageName,
} from './android-apps-apk-provisioning.utils';

describe('android APK provisioning utils', () => {
  it('quotes shell values safely', () => {
    expect(shellQuote("/data/local/tmp/app's.apk")).toBe(
      "'/data/local/tmp/app'\\''s.apk'",
    );
  });

  it('builds the staged APK install command with streamed fallback', () => {
    const command = buildPmInstallCommand("/data/local/tmp/app's.apk");

    expect(command).toContain("apk_path='/data/local/tmp/app'\\''s.apk'");
    expect(command).toContain('pm install -r -t -g "$apk_path"');
    expect(command).toContain(
      'pm install -r -t -g -S "$apk_size" - < "$apk_path"',
    );
    expect(command).toContain('run_with_timeout 180');
  });

  it('reports the staged install exit code before retrying the streamed install', () => {
    const script = [
      'sleep() { :; }',
      'pm() {',
      '  if [ "$5" = "-S" ]; then',
      '    echo "streamed install succeeded"',
      '    return 0',
      '  fi',
      '  return 23',
      '}',
      buildPmInstallCommand(__filename),
    ].join('\n');
    const result = spawnSync('sh', ['-c', script], { encoding: 'utf8' });

    expect(result.stderr).toContain('staged file failed with exit code 23');
    expect(result.stdout).toContain('streamed install succeeded');
    expect(result.status).toBe(0);
  });

  it('prefers an existing package name when Android reports it installed', () => {
    expect(
      resolveInstalledPackageName({
        packagesBefore: ['com.before'],
        packagesAfter: ['com.before', 'com.recorded'],
        existingPackageName: 'com.recorded',
      }),
    ).toBe('com.recorded');
  });

  it('uses the only newly installed package when no existing package matches', () => {
    expect(
      resolveInstalledPackageName({
        packagesBefore: ['com.before'],
        packagesAfter: ['com.before', 'com.new'],
        existingPackageName: 'com.missing',
      }),
    ).toBe('com.new');
  });

  it('uses a stable alphabetical package when multiple packages appear', () => {
    expect(
      resolveInstalledPackageName({
        packagesBefore: ['com.before'],
        packagesAfter: ['com.zeta', 'com.before', 'com.alpha'],
        existingPackageName: null,
      }),
    ).toBe('com.alpha');
  });

  it('returns null when package detection is ambiguous', () => {
    expect(
      resolveInstalledPackageName({
        packagesBefore: ['com.one', 'com.two'],
        packagesAfter: ['com.one', 'com.two'],
        existingPackageName: null,
      }),
    ).toBeNull();
  });
});
